import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotTheHousehold, SignInFailed, type Account, type Auth } from './auth.ts';
import { memoryCopy, type Copy } from './copy.ts';
import { FakeBackend, FakeRunning, FakeTodos } from './fakes.ts';
import { CANT_REACH, firstName, open, type FetchMe, type Screen } from './session.ts';
import { SignedOut, type ShoppingList } from './shopping.svelte.ts';
import type { RunningBoard } from './running.svelte.ts';
import type { TodoList } from './todos.svelte.ts';

const ROSS: Account = { id: 'ross-home', username: 'ross@example.com', name: 'Ross Graham', givenName: 'Ross' };

function fakeAuth(account: Account | null, token: string | null = 'token-1', anotherAccount = false): Auth {
	return {
		start: vi.fn(async () => account),
		token: vi.fn(async () => token),
		signIn: vi.fn(async () => {}),
		signOut: vi.fn(async () => {}),
		anotherAccount: vi.fn(async () => {}),
		wantsAnotherAccount: vi.fn(() => anotherAccount)
	};
}

const answer =
	(status: number, body: unknown = {}) =>
	async () =>
		new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const member = answer(200, { kind: 'member', member_id: 'ross' });
const offline = async (): Promise<Response> => {
	throw new TypeError('Failed to fetch');
};
const never = () => new Promise<Response>(() => {});

/** Opens the app, keeping every screen it shows. */
async function opening(
	auth: Auth,
	fetchMe: FetchMe,
	options: { copy?: Copy | null; backend?: FakeBackend; todoBackend?: FakeTodos; runningBackend?: FakeRunning } = {}
) {
	const backend = options.backend ?? new FakeBackend();
	const todoBackend = options.todoBackend ?? new FakeTodos();
	const runningBackend = options.runningBackend ?? new FakeRunning();
	const copy = memoryCopy(options.copy ?? null);
	const shown: {
		screen: Screen;
		list: ShoppingList | null;
		todos: TodoList | null;
		running: RunningBoard | null;
	}[] = [];
	const done = open({
		auth,
		fetchMe,
		api: backend,
		todoApi: todoBackend,
		runningApi: runningBackend,
		copy,
		show: (screen, list, todos = null, running = null) => shown.push({ screen, list, todos, running })
	});
	return { backend, todoBackend, runningBackend, copy, shown, done, last: () => shown.at(-1)! };
}

const todoTexts = (todos: TodoList | null) => todos?.groups.flatMap((group) => group.todos.map((todo) => todo.text));

const texts = (list: ShoppingList | null) => list?.items.map((item) => item.text);

/** A copy on the phone, as an earlier opening left it: Milk known, and Pasta added with no signal. */
function savedCopy(account = 'ross-home'): Copy {
	return {
		account,
		firstName: 'Ross',
		initial: 'R',
		list: {
			seq: 1,
			known: { milk: { id: 'milk', text: 'Milk', tickedOff: false, tickedOffAt: null, order: 1, seq: 1 } },
			queue: [{ op: { id: 'op-1', type: 'add', item_id: 'pasta', text: 'Pasta' }, at: Date.now() }],
			gone: []
		}
	};
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('opening the app', () => {
	it('is sign in (A) when nobody is signed in', async () => {
		const { done, last } = await opening(fakeAuth(null), member);
		await done;

		expect(last().screen).toEqual({ kind: 'sign-in' });
	});

	it('keeps a copy with no session usable, asking to sign in (G), as on a phone signed in before AB#94', async () => {
		const backend = new FakeBackend();
		const { done, last, copy } = await opening(fakeAuth(null), member, { copy: savedCopy(), backend });
		await done;

		const list = last().list!;
		expect(last().screen).toEqual({ kind: 'member', firstName: 'Ross', initial: 'R' });
		expect(list.reach).toBe('signed-out');
		expect(texts(list)).toEqual(['Pasta', 'Milk']);
		list.add('Eggs');
		expect(copy.saved?.account).toBe('ross-home');
		expect(copy.saved?.list.queue.map((pending) => pending.op.type)).toEqual(['add', 'add']);
		list.stop();
	});

	it('sends what waited once the same account signs in again', async () => {
		const backend = new FakeBackend();
		// With no session, the backend is never reached: the API says to sign in.
		backend.failing = new SignedOut();
		backend.failChanges = new SignedOut();
		const before = await opening(fakeAuth(null), member, { copy: savedCopy(), backend });
		await before.done;
		before.last().list!.add('Eggs');
		before.last().list!.stop();
		expect(backend.items.size).toBe(0);
		backend.failing = null;
		backend.failChanges = null;

		const after = await opening(fakeAuth(ROSS), member, { copy: before.copy.saved, backend });
		await after.done;

		expect([...backend.items.values()].map((item) => item.text).sort()).toEqual(['Eggs', 'Pasta']);
		expect(after.last().list?.waiting).toBe(0);
		after.last().list?.stop();
	});

	it('is not this account (B), with its email, when the sign-in was an account that isn’t the Household’s', async () => {
		const auth = fakeAuth(null);
		auth.start = vi.fn(async () => {
			throw new NotTheHousehold('stranger@example.com');
		});
		const { done, last, copy } = await opening(auth, member, { copy: savedCopy() });
		await done;

		expect(last().screen).toEqual({ kind: 'refused', email: 'stranger@example.com' });
		expect(copy.saved).toBeNull();
	});

	it("says signing in didn't finish, not that there's no signal, when the sign-in came back with an error", async () => {
		const auth = fakeAuth(null);
		auth.start = vi.fn(async () => {
			throw new SignInFailed('access_denied');
		});
		const { done, last } = await opening(auth, member);
		await done;

		expect(last().screen).toEqual({ kind: 'sign-in-failed' });
	});

	it('goes straight on to choosing an account after Use another account', async () => {
		const auth = fakeAuth(null, null, true);
		const { done, last } = await opening(auth, member);
		await done;

		expect(last().screen).toEqual({ kind: 'loading' });
		expect(auth.signIn).toHaveBeenCalledOnce();
	});

	it('with no copy, loads the list from the backend and saves it on the phone', async () => {
		const backend = new FakeBackend();
		backend.elsewhere('add', 'milk', 'Milk');
		const { done, last, copy } = await opening(fakeAuth(ROSS), member, { backend });
		await done;

		expect(last().screen).toEqual({ kind: 'member', firstName: 'Ross', initial: 'R' });
		expect(texts(last().list)).toEqual(['Milk']);
		expect(copy.saved).toMatchObject({ account: 'ross-home', firstName: 'Ross', initial: 'R', list: { seq: 1 } });
		last().list?.stop();
	});

	it("with no copy and no signal, says it can't reach FamilyHub", async () => {
		const { done, last } = await opening(fakeAuth(ROSS), offline);
		await done;

		expect(last().screen).toEqual({ kind: 'problem', message: CANT_REACH });
	});

	it("is not this account (B), with its email, when the backend says it isn't the Household's", async () => {
		const { done, last } = await opening(fakeAuth(ROSS), answer(403, { detail: 'No' }));
		await done;

		expect(last().screen).toEqual({ kind: 'refused', email: 'ross@example.com' });
	});

	it("is sign in again when the token can't be renewed quietly, or the backend doesn't accept it", async () => {
		const quietly = await opening(fakeAuth(ROSS, null), member);
		await quietly.done;
		const refused = await opening(fakeAuth(ROSS), answer(401));
		await refused.done;

		expect(quietly.last().screen).toEqual({ kind: 'sign-in' });
		expect(refused.last().screen).toEqual({ kind: 'sign-in' });
	});
});

describe('opening from the phone’s copy (AB#58)', () => {
	it('shows the list from the copy straight away, before the backend answers', async () => {
		const { shown } = await opening(fakeAuth(ROSS), never, { copy: savedCopy() });
		await vi.advanceTimersByTimeAsync(0);

		expect(shown).toHaveLength(1);
		expect(shown[0]!.screen).toEqual({ kind: 'member', firstName: 'Ross', initial: 'R' });
		expect(texts(shown[0]!.list)).toEqual(['Pasta', 'Milk']);
		expect(shown[0]!.list?.items.find((item) => item.text === 'Pasta')?.waiting).toBe(true);
		shown[0]!.list?.stop();
	});

	it('then sends what was waiting and catches up', async () => {
		const backend = new FakeBackend();
		backend.elsewhere('add', 'milk', 'Milk');
		backend.elsewhere('add', 'hub-1', 'Plasters');
		const { done, last, copy } = await opening(fakeAuth(ROSS), member, { copy: savedCopy(), backend });
		await done;

		const list = last().list!;
		expect(backend.items.get('pasta')?.text).toBe('Pasta');
		expect(texts(list)).toEqual(['Pasta', 'Plasters', 'Milk']);
		expect(list.waiting).toBe(0);
		expect(copy.saved?.list.queue).toEqual([]);
		list.stop();
	});

	it('stays on the list, marked offline, when there is no signal', async () => {
		const backend = new FakeBackend();
		backend.failing = new TypeError('Failed to fetch');
		backend.failChanges = new TypeError('Failed to fetch');
		const auth = fakeAuth(ROSS);
		auth.token = vi.fn(async () => {
			throw new Error('no_network_connectivity');
		});
		const { done, last } = await opening(auth, offline, { copy: savedCopy(), backend });
		await done;

		expect(last().screen.kind).toBe('member');
		expect(last().list?.reach).toBe('offline');
		expect(last().list?.waiting).toBe(1);
		last().list?.stop();
	});

	it("keeps the list usable, asking to sign in again, when the token can't be renewed (screen G)", async () => {
		const { done, last, copy } = await opening(fakeAuth(ROSS, null), member, { copy: savedCopy() });
		await done;

		const list = last().list!;
		expect(last().screen.kind).toBe('member');
		expect(list.reach).toBe('signed-out');
		list.add('Eggs');
		expect(copy.saved?.list.queue.map((pending) => pending.op.type)).toEqual(['add', 'add']);
		list.stop();
	});

	it("goes to screen B, and drops the copy, when the account's no longer the Household's", async () => {
		const { done, last, copy } = await opening(fakeAuth(ROSS), answer(403), { copy: savedCopy() });
		await done;

		expect(last().screen).toEqual({ kind: 'refused', email: 'ross@example.com' });
		expect(last().list).toBeNull();
		expect(copy.saved).toBeNull();
	});

	it("never shows or sends another account's copy", async () => {
		const backend = new FakeBackend();
		const { done, shown, copy } = await opening(fakeAuth(ROSS), member, { copy: savedCopy('someone-else'), backend });
		await done;

		expect(shown.map(({ list }) => texts(list))).toEqual([[]]);
		expect(backend.sent).toEqual([]);
		expect(copy.saved?.account).toBe('ross-home');
		shown.at(-1)!.list?.stop();
	});
});

describe('Running, beside them (AB#216)', () => {
	it('comes from the backend with the list, and is kept on the phone', async () => {
		const runningBackend = new FakeRunning();
		runningBackend.elsewhere({ type: 'add_athlete', athlete_id: 'alex', name: 'Alex' });
		const { done, last, copy } = await opening(fakeAuth(ROSS), member, { runningBackend });
		await done;

		expect(last().running?.athletes.map((athlete) => athlete.name)).toEqual(['Alex']);
		expect(copy.saved?.running?.athletes.alex?.name).toBe('Alex');
		last().list?.stop();
		last().todos?.stop();
		last().running?.stop();
	});

	it('opens from the copy, catches up, and needs signing in again with the rest', async () => {
		const saved: Copy = {
			...savedCopy(),
			running: {
				seq: 1,
				athletes: { alex: { id: 'alex', name: 'Alex', memberId: null, seq: 1 } },
				events: {},
				results: {},
				queue: [],
				gone: [],
				picked: null,
				memberId: null
			}
		};
		const { done, last } = await opening(fakeAuth(null), member, { copy: saved });
		await done;

		expect(last().running?.athletes.map((athlete) => athlete.name)).toEqual(['Alex']);
		expect(last().running?.reach).toBe('signed-out');
		last().list?.stop();
		last().todos?.stop();
		last().running?.stop();
	});
});

describe('the To-dos, beside the Shopping list (AB#120)', () => {
	const bins = { type: 'add_todo' as const, todo_id: 'bins', text: 'Put the bins out', due: '2099-12-31' };

	it('with no copy, come from the backend with the list, and are kept on the phone', async () => {
		const todoBackend = new FakeTodos();
		todoBackend.elsewhere(bins);
		const { done, last, copy } = await opening(fakeAuth(ROSS), member, { todoBackend });
		await done;

		expect(last().screen.kind).toBe('member');
		expect(todoTexts(last().todos)).toEqual(['Put the bins out']);
		expect(copy.saved?.todos?.known.bins?.text).toBe('Put the bins out');
		last().list?.stop();
		last().todos?.stop();
	});

	it("don't hold up the Shopping list when they can't be had, and keep trying", async () => {
		const todoBackend = new FakeTodos();
		todoBackend.failing = new TypeError('Failed to fetch');
		const { done, last } = await opening(fakeAuth(ROSS), member, { todoBackend });
		await done;

		expect(last().screen.kind).toBe('member');
		expect(last().todos?.reach).toBe('offline');
		todoBackend.failing = null;
		todoBackend.elsewhere(bins);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(todoTexts(last().todos)).toEqual(['Put the bins out']);
		last().list?.stop();
		last().todos?.stop();
	});

	it('open from the copy with what waited, then send it and catch up', async () => {
		const saved: Copy = {
			...savedCopy(),
			todos: {
				seq: 0,
				known: {},
				queue: [
					{
						op: { id: 'op-t', type: 'add_todo', todo_id: 'gate', text: 'Fix the gate latch' },
						at: Date.now()
					}
				],
				gone: []
			}
		};
		const todoBackend = new FakeTodos();
		todoBackend.elsewhere(bins);
		const { done, shown, last } = await opening(fakeAuth(ROSS), member, { copy: saved, todoBackend });

		await done;
		expect(shown[0]!.screen.kind).toBe('member');
		expect(todoTexts(last().todos)).toEqual(['Fix the gate latch', 'Put the bins out']);
		expect(todoBackend.todos.get('gate')?.text).toBe('Fix the gate latch');
		last().list?.stop();
		last().todos?.stop();
	});

	it('show from the copy straight away, before the backend answers', async () => {
		const saved: Copy = {
			...savedCopy(),
			todos: {
				seq: 1,
				known: {
					gate: {
						id: 'gate',
						text: 'Fix the gate latch',
						due: null,
						repeat: null,
						tickedOff: false,
						tickedOffAt: null,
						doneOccurrence: null,
						doneAt: null,
						seq: 1
					}
				},
				queue: [],
				gone: []
			}
		};
		const { shown } = await opening(fakeAuth(ROSS), never, { copy: saved });
		await vi.advanceTimersByTimeAsync(0);

		expect(shown).toHaveLength(1);
		expect(todoTexts(shown[0]!.todos)).toEqual(['Fix the gate latch']);
		shown[0]!.list?.stop();
		shown[0]!.todos?.stop();
	});

	it('come with the catch-up when the copy was saved before there were To-dos', async () => {
		const todoBackend = new FakeTodos();
		todoBackend.elsewhere(bins);
		const { done, last } = await opening(fakeAuth(ROSS), member, { copy: savedCopy(), todoBackend });
		await done;

		expect(todoTexts(last().todos)).toEqual(['Put the bins out']);
		last().list?.stop();
		last().todos?.stop();
	});

	it('keep changes until signing in again, when sign-in has run out (screen G)', async () => {
		const { done, last, copy } = await opening(fakeAuth(ROSS, null), member, { copy: savedCopy() });
		await done;

		const todos = last().todos!;
		expect(todos.reach).toBe('signed-out');
		todos.add({ text: 'Fix the gate latch', due: null, repeat: null });
		expect(copy.saved?.todos?.queue.map((pending) => pending.op.type)).toEqual(['add_todo']);
		last().list?.stop();
		todos.stop();
	});
});

describe('a first name', () => {
	it("is the given name, else the first word of the name, else the email's start", () => {
		expect(firstName(ROSS)).toBe('Ross');
		expect(firstName({ id: 'a', username: 'x@example.com', name: '  Sam  Jones ' })).toBe('Sam');
		expect(firstName({ id: 'b', username: 'sam.jones@example.com' })).toBe('sam.jones');
	});
});
