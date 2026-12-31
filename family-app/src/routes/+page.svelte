<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		backendHubPhotos,
		backendList,
		backendPhotos,
		backendRunning,
		backendTodos,
		type BackendList
	} from '#lib/api.ts';
	import { backendAuth, type Auth } from '#lib/auth.ts';
	import { readConfig } from '#lib/config.ts';
	import { indexedDbCopy } from '#lib/copy.ts';
	import { HubPhotos, type PhotoOperation } from '#lib/hub-photos.svelte.ts';
	import { Live } from '#lib/live.ts';
	import { indexedDbInbox, indexedDbQueue } from '#lib/photo-store.ts';
	import Photos from '#lib/Photos.svelte';
	import { PhotoUploads } from '#lib/photos.svelte.ts';
	import Problem from '#lib/Problem.svelte';
	import Refused from '#lib/Refused.svelte';
	import Running from '#lib/Running.svelte';
	import type { RunningBoard } from '#lib/running.svelte.ts';
	import { CANT_REACH, open, SIGN_IN_FAILED, type Screen } from '#lib/session.ts';
	import Shopping from '#lib/Shopping.svelte';
	import type { ShoppingList } from '#lib/shopping.svelte.ts';
	import SignIn from '#lib/SignIn.svelte';
	import Tabs, { type Tab } from '#lib/Tabs.svelte';
	import Todos from '#lib/Todos.svelte';
	import type { TodoList } from '#lib/todos.svelte.ts';

	const config = readConfig();
	const copy = indexedDbCopy();
	// Photos on their way to the Hub, and what a share brought (AB#144).
	const photoQueue = indexedDbQueue();
	const inbox = indexedDbInbox();
	let photos: PhotoUploads | null = $state(null);
	// The Hub's photos, to see and delete (AB#147), with the deletes and restores not yet sent kept on the phone.
	let hubPhotos: HubPhotos | null = $state(null);
	const PHOTO_CHANGES = 'familyhub.photo-changes';
	const openPhoto = $derived(page.state.photo ?? null);
	let screen: Screen = $state({ kind: 'loading' });
	let list: ShoppingList | null = $state(null);
	let todos: TodoList | null = $state(null);
	let running: RunningBoard | null = $state(null);
	// Which list shows: Shopping when the app opens (AB#120), or Photos after a share (AB#144).
	let tab: Tab = $state(new URL(location.href).searchParams.has('share') ? 'photos' : 'shopping');
	let auth: Auth | null = null;
	// Live updates for the list showing, while the app's in front (AB#59).
	let live: Live | null = null;

	function showList(
		shown: ShoppingList | null,
		shownTodos: TodoList | null,
		shownRunning: RunningBoard | null,
		api: BackendList
	) {
		if (list === shown && todos === shownTodos && running === shownRunning) return;
		if (list && list !== shown) list.stop();
		if (todos && todos !== shownTodos) todos.stop();
		if (running && running !== shownRunning) running.stop();
		live?.stop();
		live = null;
		list = shown;
		todos = shownTodos;
		running = shownRunning;
		if (!shown) return;
		live = new Live({
			liveUrl: () => api.liveUrl(),
			onchanged: (changed, seq) => {
				if (changed === 'shopping') void shown.heard(seq);
				if (changed === 'todos') void shownTodos?.heard(seq);
				if (changed === 'running') void shownRunning?.heard(seq);
				if (changed === 'photos') void hubPhotos?.heard(seq);
			},
			onconnected: () => {
				void shown.catchUp();
				void shownTodos?.catchUp();
				void shownRunning?.catchUp();
				void hubPhotos?.catchUp();
			},
			onsignedout: () => {
				shown.signedOut();
				shownTodos?.signedOut();
				shownRunning?.signedOut();
				hubPhotos?.signedOut();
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
		const runningApi = backendRunning(config.apiUrl, () => signIn.token());
		const photoApi = backendPhotos(config.apiUrl, () => signIn.token());
		const hubApi = backendHubPhotos(config.apiUrl, () => signIn.token());
		showList(null, null, null, api);
		try {
			await open({
				auth: signIn,
				fetchMe: (token) => fetch(`${config.apiUrl}/me`, { headers: { Authorization: `Bearer ${token}` } }),
				api,
				todoApi,
				runningApi,
				copy,
				show: (shown, shownList, shownTodos = null, shownRunning = null) => {
					showList(shownList, shownTodos, shownRunning, api);
					screen = shown;
					if (shown.kind === 'member') {
						void startHubPhotos(new HubPhotos(hubApi, { onchange: keepPhotoChanges }));
						void startPhotos(new PhotoUploads(photoApi, photoQueue));
					}
				}
			});
		} catch {
			screen = { kind: 'problem', message: CANT_REACH };
		}
	}

	/**
	 * Photos for the Member, once: what's waiting in the phone's queue carries on, and photos a share brought are
	 * added, on the Photos tab. A share's photos wait in the inbox until someone signed in takes them.
	 */
	async function startPhotos(uploads: PhotoUploads) {
		if (photos) return;
		photos = uploads;
		const restoring = uploads.restore();
		const shared = await inbox.take().catch(() => []);
		if (new URL(location.href).searchParams.has('share')) void goto('/', { shallow: true, replace: true });
		if (shared.length) {
			tab = 'photos';
			await uploads.add(shared);
		}
		await restoring;
	}

	/** The Hub's photos for the Member, once, with any deletes or restores the phone kept sent. */
	async function startHubPhotos(hub: HubPhotos) {
		if (hubPhotos) return;
		hubPhotos = hub;
		hub.restorePending(keptPhotoChanges());
		await hub.visible();
	}

	function keptPhotoChanges(): PhotoOperation[] {
		try {
			return JSON.parse(localStorage.getItem(PHOTO_CHANGES) ?? '[]') as PhotoOperation[];
		} catch {
			return [];
		}
	}

	function keepPhotoChanges() {
		try {
			const pending = hubPhotos?.pending() ?? [];
			if (pending.length) localStorage.setItem(PHOTO_CHANGES, JSON.stringify(pending));
			else localStorage.removeItem(PHOTO_CHANGES);
		} catch {
			// The phone's storage is full or blocked: the change is still sent while the app's open.
		}
	}

	/** Opens one of the Hub's photos as a step in the history, so Back closes it; moving replaces the step. */
	function showPhoto(id: string, moving: boolean) {
		void goto(page.url.href, { state: { photo: id }, shallow: true, reset: false, replaceState: moving });
	}

	function closePhoto() {
		if (page.state.photo) history.back();
	}

	// Sign out clears the list from the phone, so the next person to use it doesn't see it (AB#58).
	async function signOut() {
		live?.stop();
		list?.stop();
		todos?.stop();
		running?.stop();
		photos?.stop();
		hubPhotos?.stop();
		try {
			localStorage.removeItem(PHOTO_CHANGES);
		} catch {
			// Nothing kept.
		}
		await copy.clear().catch(() => {});
		// The photos waiting and what a share brought go too: the next person to use the phone doesn't send them.
		await photoQueue.clear().catch(() => {});
		await inbox.clear().catch(() => {});
		await auth?.signOut();
	}

	onMount(() => {
		void load();
		const changed = () => {
			if (document.visibilityState === 'hidden') {
				list?.hidden();
				todos?.hidden();
				running?.hidden();
				live?.stop();
			} else {
				void list?.visible();
				void todos?.visible();
				void running?.visible();
				void photos?.online();
				void hubPhotos?.visible();
				live?.start();
			}
		};
		const online = () => {
			void list?.visible();
			void todos?.visible();
			void running?.visible();
			void photos?.online();
			void hubPhotos?.visible();
		};
		document.addEventListener('visibilitychange', changed);
		addEventListener('online', online);
		return () => {
			document.removeEventListener('visibilitychange', changed);
			removeEventListener('online', online);
			live?.stop();
			list?.stop();
			todos?.stop();
			running?.stop();
			photos?.stop();
			hubPhotos?.stop();
		};
	});
</script>

{#if screen.kind === 'sign-in'}
	<SignIn onsignin={() => auth?.signIn()} />
{:else if screen.kind === 'member' && list}
	{@const unsent =
		list.waiting + (todos?.waiting ?? 0) + (running?.waiting ?? 0) + (photos?.waiting ?? 0) + (hubPhotos?.waiting ?? 0)}
	<div class="lists">
		{#if tab === 'photos' && photos}
			<Photos
				uploads={photos}
				hub={hubPhotos}
				open={openPhoto}
				onopen={showPhoto}
				onclose={closePhoto}
				firstName={screen.firstName}
				initial={screen.initial}
				{unsent}
				onsignout={signOut}
				onsignin={() => auth?.signIn()}
				onpick={(files) => void photos?.add(files)}
			/>
		{:else if tab === 'running' && running}
			<Running
				board={running}
				firstName={screen.firstName}
				initial={screen.initial}
				{unsent}
				onsignout={signOut}
				onsignin={() => auth?.signIn()}
			/>
		{:else if tab === 'todos' && todos}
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
