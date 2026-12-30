// What the app shows when it opens (design/mockups/family-app): sign in (A), the Household's Member with the
// Shopping list and To-dos (AB#120), or an account that isn't the Household's (B), decided by the backend's GET /me.
// With a copy of the lists on the phone for the account that's signed in, they show from it straight away, before
// the backend has answered, so the app opens in a shop with no signal (AB#58); the backend is asked afterwards.
import { NotTheHousehold, SignInFailed, type Account, type Auth } from './auth.ts';
import type { CopyStore } from './copy.ts';
import { RunningBoard, type RunningApi } from './running.svelte.ts';
import { ShoppingList, SignedOut, type ListApi } from './shopping.svelte.ts';
import { TodoList, type TodoApi } from './todos.svelte.ts';

export type Screen =
	| { kind: 'loading' }
	| { kind: 'not-set-up' }
	| { kind: 'sign-in' }
	| { kind: 'sign-in-failed' }
	| { kind: 'member'; firstName: string; initial: string }
	| { kind: 'refused'; email: string }
	| { kind: 'problem'; message: string };

export const CANT_REACH = "Can't reach FamilyHub right now. Check the signal, then try again.";
export const SIGN_IN_FAILED = "Signing in didn't finish.";

export function firstName(account: Account): string {
	return account.givenName ?? account.name?.trim().split(/\s+/)[0] ?? account.username.split('@')[0]!;
}

/** Asks the backend who the token is for. */
export type FetchMe = (token: string) => Promise<Response>;

export interface Opening {
	auth: Auth;
	fetchMe: FetchMe;
	api: ListApi;
	todoApi: TodoApi;
	runningApi: RunningApi;
	copy: CopyStore;
	/** Shows a screen, with the lists when it's the Member's. Called again if the backend changes the answer. */
	show: (
		screen: Screen,
		list: ShoppingList | null,
		todos?: TodoList | null,
		running?: RunningBoard | null
	) => void;
}

/** Opens the app: from the phone's copy if there's one for this account, else from the backend. */
export async function open({ auth, fetchMe, api, todoApi, runningApi, copy, show }: Opening): Promise<void> {
	let account: Account | null;
	try {
		account = await auth.start();
	} catch (error) {
		// Cancelled at the account choice, or refused by the tenant: not a signal problem.
		if (error instanceof SignInFailed) return show({ kind: 'sign-in-failed' }, null);
		// Signed in, but not with one of the Household's accounts: any copy on the phone isn't theirs, and goes.
		if (error instanceof NotTheHousehold) {
			await copy.clear().catch(() => {});
			return show({ kind: 'refused', email: error.email }, null);
		}
		throw error;
	}
	const saved = await copy.read().catch(() => null);
	// A copy that isn't this account's is never shown, and goes.
	if (saved && account && saved.account !== account.id) await copy.clear();

	if (!account) {
		// Back from signing out on screen B: straight on to choosing another account.
		if (auth.wantsAnotherAccount()) {
			show({ kind: 'loading' }, null);
			return auth.signIn();
		}
		// No session, but a copy: sign-in has run out, as on a phone signed in before AB#94, or one whose session
		// was ended. It isn't Sign out, which clears the copy. The list stays usable, keeping changes until the
		// same account signs in again (screen G).
		if (saved) {
			const keep = () =>
				void copy
					.write({
						...saved,
						list: kept.snapshot(),
						todos: keptTodos.snapshot(),
						running: keptRunning.snapshot()
					})
					.catch(() => {});
			const kept: ShoppingList = new ShoppingList(api, { onchange: keep });
			const keptTodos: TodoList = new TodoList(todoApi, { onchange: keep });
			const keptRunning: RunningBoard = new RunningBoard(runningApi, { onchange: keep });
			kept.restore(saved.list);
			keptTodos.restore(saved.todos);
			keptRunning.restore(saved.running);
			show({ kind: 'member', firstName: saved.firstName, initial: saved.initial }, kept, keptTodos, keptRunning);
			kept.signedOut();
			keptTodos.signedOut();
			return keptRunning.signedOut();
		}
		return show({ kind: 'sign-in' }, null);
	}

	const signedIn = account;
	const changed = () => void keep().catch(() => {});
	const list: ShoppingList = new ShoppingList(api, { onchange: changed });
	const todos: TodoList = new TodoList(todoApi, { onchange: changed });
	const running: RunningBoard = new RunningBoard(runningApi, { onchange: changed });
	let names = { firstName: saved?.firstName ?? '', initial: saved?.initial ?? '' };
	const keep = () =>
		copy.write({
			account: signedIn.id,
			...names,
			list: list.snapshot(),
			todos: todos.snapshot(),
			running: running.snapshot()
		});

	if (saved && saved.account === account.id) {
		list.restore(saved.list);
		// A copy saved before AB#120 has no To-dos: they come with the catch-up.
		todos.restore(saved.todos);
		// A copy saved before AB#216 has no Running: it comes with the catch-up too.
		running.restore(saved.running);
		show({ kind: 'member', ...names }, list, todos, running);
		const checked = await check(auth, account, fetchMe);
		if (checked.kind === 'refused') {
			list.stop();
			todos.stop();
			running.stop();
			await copy.clear();
			return show(checked, null);
		}
		// Sign-in has run out: the lists stay usable, keeping changes until it's done (screen G).
		if (checked.kind === 'sign-in') {
			list.signedOut();
			todos.signedOut();
			return running.signedOut();
		}
		// A Member, or the backend can't be reached, which refresh finds and keeps trying.
		await Promise.all([list.refresh(), todos.refresh(), running.refresh()]);
		return;
	}

	const checked = await check(auth, account, fetchMe);
	if (checked.kind !== 'member') return show(checked, null);
	try {
		await list.load();
	} catch (error) {
		return show(error instanceof SignedOut ? { kind: 'sign-in' } : { kind: 'problem', message: CANT_REACH }, null);
	}
	names = { firstName: checked.firstName, initial: checked.initial };
	await keep().catch(() => {});
	// The Shopping list is what's needed in a shop, so the To-dos and Running don't hold it up: they come with a catch-up,
	// which keeps trying if they can't be had yet.
	todos.restore(undefined);
	running.restore(undefined);
	show(checked, list, todos, running);
	await Promise.all([todos.refresh(), running.refresh()]);
}

/** Asks the backend who's signed in. */
async function check(auth: Auth, account: Account, fetchMe: FetchMe): Promise<Screen> {
	let token: string | null;
	try {
		token = await auth.token();
	} catch {
		// Renewing needs the network, and there's none.
		return { kind: 'problem', message: CANT_REACH };
	}
	if (!token) return { kind: 'sign-in' };

	let response: Response;
	try {
		response = await fetchMe(token);
	} catch {
		return { kind: 'problem', message: CANT_REACH };
	}
	// Signed in, but not with one of the Household's accounts.
	if (response.status === 403) return { kind: 'refused', email: account.username };
	// The backend didn't accept the token, so sign in afresh.
	if (response.status === 401) return { kind: 'sign-in' };
	if (!response.ok) return { kind: 'problem', message: CANT_REACH };

	const me = (await response.json()) as { kind?: string };
	if (me.kind !== 'member') return { kind: 'problem', message: CANT_REACH };
	const name = firstName(account);
	return { kind: 'member', firstName: name, initial: name.charAt(0).toUpperCase() };
}
