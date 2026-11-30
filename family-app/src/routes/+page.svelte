<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { backendList, backendTodos, type BackendList } from '#lib/api.ts';
	import { backendAuth, type Auth } from '#lib/auth.ts';
	import { readConfig } from '#lib/config.ts';
	import { indexedDbCopy } from '#lib/copy.ts';
	import { Live } from '#lib/live.ts';
	import Problem from '#lib/Problem.svelte';
	import Refused from '#lib/Refused.svelte';
	import { CANT_REACH, open, SIGN_IN_FAILED, type Screen } from '#lib/session.ts';
	import Shopping from '#lib/Shopping.svelte';
	import type { ShoppingList } from '#lib/shopping.svelte.ts';
	import SignIn from '#lib/SignIn.svelte';
	import Tabs, { type Tab } from '#lib/Tabs.svelte';
	import Todos from '#lib/Todos.svelte';
	import type { TodoList } from '#lib/todos.svelte.ts';

	const config = readConfig();
	const copy = indexedDbCopy();
	let screen: Screen = $state({ kind: 'loading' });
	let list: ShoppingList | null = $state(null);
	let todos: TodoList | null = $state(null);
	// Which list shows: Shopping when the app opens (AB#120).
	let tab: Tab = $state('shopping');
	let auth: Auth | null = null;
	// Live updates for the list showing, while the app's in front (AB#59).
	let live: Live | null = null;

	function showList(shown: ShoppingList | null, shownTodos: TodoList | null, api: BackendList) {
		if (list === shown && todos === shownTodos) return;
		if (list && list !== shown) list.stop();
		if (todos && todos !== shownTodos) todos.stop();
		live?.stop();
		live = null;
		list = shown;
		todos = shownTodos;
		if (!shown) return;
		live = new Live({
			liveUrl: () => api.liveUrl(),
			onchanged: (changed, seq) => {
				if (changed === 'shopping') void shown.heard(seq);
				if (changed === 'todos') void shownTodos?.heard(seq);
			},
			onconnected: () => {
				void shown.catchUp();
				void shownTodos?.catchUp();
			},
			onsignedout: () => {
				shown.signedOut();
				shownTodos?.signedOut();
			}
		});
		if (document.visibilityState !== 'hidden') live.start();
	}

	async function load() {
		if (!config) {
			screen = { kind: 'not-set-up' };
			return;
		}
		// The address is changed through SvelteKit, so its router keeps up.
		const browser = {
			location,
			go: (url: string) => location.assign(url),
			replace: (path: string) => void goto(path, { shallow: true, replace: true })
		};
		const signIn = (auth ??= backendAuth(config, location.origin, fetch, browser));
		const api = backendList(config.apiUrl, () => signIn.token());
		const todoApi = backendTodos(config.apiUrl, () => signIn.token());
		showList(null, null, api);
		try {
			await open({
				auth: signIn,
				fetchMe: (token) => fetch(`${config.apiUrl}/me`, { headers: { Authorization: `Bearer ${token}` } }),
				api,
				todoApi,
				copy,
				show: (shown, shownList, shownTodos = null) => {
					showList(shownList, shownTodos, api);
					screen = shown;
				}
			});
		} catch {
			screen = { kind: 'problem', message: CANT_REACH };
		}
	}

	// Sign out clears the list from the phone, so the next person to use it doesn't see it (AB#58).
	async function signOut() {
		live?.stop();
		list?.stop();
		todos?.stop();
		await copy.clear().catch(() => {});
		await auth?.signOut();
	}

	onMount(() => {
		void load();
		const changed = () => {
			if (document.visibilityState === 'hidden') {
				list?.hidden();
				todos?.hidden();
				live?.stop();
			} else {
				void list?.visible();
				void todos?.visible();
				live?.start();
			}
		};
		const online = () => {
			void list?.visible();
			void todos?.visible();
		};
		document.addEventListener('visibilitychange', changed);
		addEventListener('online', online);
		return () => {
			document.removeEventListener('visibilitychange', changed);
			removeEventListener('online', online);
			live?.stop();
			list?.stop();
			todos?.stop();
		};
	});
</script>

{#if screen.kind === 'sign-in'}
	<SignIn onsignin={() => auth?.signIn()} />
{:else if screen.kind === 'member' && list}
	{@const unsent = list.waiting + (todos?.waiting ?? 0)}
	<div class="lists">
		{#if tab === 'todos' && todos}
			<Todos
				list={todos}
				firstName={screen.firstName}
				initial={screen.initial}
				{unsent}
				onsignout={signOut}
				onsignin={() => auth?.signIn()}
			/>
		{:else}
			<Shopping
				{list}
				firstName={screen.firstName}
				initial={screen.initial}
				{unsent}
				onsignout={signOut}
				onsignin={() => auth?.signIn()}
			/>
		{/if}
		<Tabs bind:tab />
	</div>
{:else if screen.kind === 'refused'}
	<Refused email={screen.email} onanother={() => auth?.anotherAccount()} />
{:else if screen.kind === 'sign-in-failed'}
	<Problem message={SIGN_IN_FAILED} retry="Sign in again" onretry={() => auth?.signIn()} />
{:else if screen.kind === 'problem'}
	<Problem message={screen.message} onretry={load} />
{:else if screen.kind === 'not-set-up'}
	<Problem message="Sign-in isn't set up in this version of the app yet." />
{/if}

<style>
	/* The list showing, with the tabs at the bottom (AB#120). */
	.lists {
		height: 100dvh;
		display: flex;
		flex-direction: column;
	}
</style>
