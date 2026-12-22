<script lang="ts">
	import { untrack } from 'svelte';
	import { sendChange } from '#lib/quick-action.ts';
	import RegularsPanel from './RegularsPanel.svelte';
	import {
		columnRows,
		inShoppingOrder,
		matchName,
		type ShoppingChange,
		type ShoppingItem,
		type ShoppingStatus
	} from '#lib/shopping.ts';

	let {
		items,
		status,
		rows,
		columns = 1,
		moreHref
	}: {
		items: ShoppingItem[];
		status: ShoppingStatus;
		/** Rows per column, at least. Without moreHref, columns grow longer to hold the whole list, which scrolls up and down. */
		rows: number;
		columns?: number;
		/** Where "+N more" goes when the list doesn't fit. Without it, the list scrolls up and down. */
		moreHref?: string;
	} = $props();

	const ROW = 64;
	const ROW_GAP = 8;
	const LONG_PRESS_MS = 600;

	// Changes show straight away and are undone if Google turns them down.
	let ticked: Record<string, boolean> = $state({});
	let removed: Record<string, boolean> = $state({});
	let added: { id: string; text: string }[] = $state([]);
	let problem: string | null = $state(null);
	let removing: string | null = $state(null);
	let adding = $state(false);
	let draft = $state('');
	let choosingRegulars = $state(false);
	// Says how many regulars went on, for a few seconds after the panel closes.
	let addedNote: string | null = $state(null);
	let noteTimer: ReturnType<typeof setTimeout> | undefined;
	const NOTE_MS = 4000;

	function regularsClosed(added: number) {
		choosingRegulars = false;
		if (added === 0) return;
		addedNote = `Added ${added} to Shopping`;
		clearTimeout(noteTimer);
		noteTimer = setTimeout(() => (addedNote = null), NOTE_MS);
	}

	const shown = $derived([
		...added.map((a) => ({ id: a.id, text: a.text, tickedOff: false, pending: true })),
		...items
			.filter((i) => !removed[i.id])
			.map((i) => ({ ...i, tickedOff: ticked[i.id] ?? i.tickedOff, pending: false }))
	]);
	// A–Z, still to get first (AB#124).
	const ordered = $derived(inShoppingOrder(shown));
	const toGet = $derived(shown.filter((i) => !i.tickedOff).length);
	const capacity = $derived(rows * columns);
	const visible = $derived(moreHref && ordered.length > capacity ? ordered.slice(0, capacity - 1) : ordered);
	// The columns read down then across: at least `rows` long, longer once the list passes what they hold (AB#169).
	const gridRows = $derived(moreHref ? rows : columnRows(ordered.length, rows, columns));
	const more = $derived(ordered.length - visible.length);

	// A new item flashes in its place for a couple of seconds, wherever it came from: added here, on a phone or from
	// Regulars (AB#124). What's on the list when it first shows, or was seen before, never flashes. An item added here
	// flashes as soon as it shows as pending, and the saved item that replaces it carries on the same flash.
	const FLASH_MS = 2000;
	let flashes: Record<string, number> = $state({});
	let seen: Set<string> | null = null;
	$effect(() => {
		const items = shown;
		untrack(() => {
			if (seen === null) {
				// Only ever read inside untrack, so it needn't be reactive.
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				seen = new Set(items.map((i) => i.id));
				return;
			}
			const now = Date.now();
			for (const item of items) {
				if (seen.has(item.id)) continue;
				seen.add(item.id);
				const sameName = item.pending ? undefined : added.find((a) => matchName(a.text) === matchName(item.text));
				// The pending item's flash, if it's still going. A save slower than the flash doesn't flash again.
				const started = sameName ? flashes[sameName.id] : now;
				if (started === undefined || now - started >= FLASH_MS) continue;
				flashes[item.id] = started;
				setTimeout(() => delete flashes[item.id], FLASH_MS - (now - started));
			}
		});
	});

	/** Fades the highlight behind a new item's row, carrying on from when it started, after scrolling it into view. */
	function flash(node: HTMLElement, started: number | undefined) {
		let animation: Animation | undefined;
		function start(from: number | undefined) {
			animation?.cancel();
			if (from === undefined) return;
			const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
			node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: still ? 'instant' : 'smooth' });
			const colour = getComputedStyle(node).getPropertyValue('--flash');
			// Without motion, the highlight holds until it goes, rather than fading.
			animation = node.animate([{ backgroundColor: colour }, { backgroundColor: 'transparent' }], {
				duration: FLASH_MS,
				easing: still ? 'step-end' : 'ease-in'
			});
			animation.currentTime = Math.min(Date.now() - from, FLASH_MS);
		}
		start(started);
		return {
			update(next: number | undefined) {
				if (next !== started) start((started = next));
			},
			destroy: () => animation?.cancel()
		};
	}

	async function send(change: ShoppingChange): Promise<boolean> {
		problem = await sendChange('/api/shopping', change);
		return problem === null;
	}

	async function toggle(item: { id: string; tickedOff: boolean; pending: boolean }) {
		if (pressedLong) {
			pressedLong = false;
			return;
		}
		if (item.pending) return;
		ticked[item.id] = !item.tickedOff;
		await send({ action: 'tick', id: item.id, tickedOff: !item.tickedOff });
		delete ticked[item.id];
	}

	async function remove(id: string) {
		removing = null;
		removed[id] = true;
		await send({ action: 'remove', id });
		delete removed[id];
	}

	async function add(event: SubmitEvent) {
		event.preventDefault();
		const text = draft.trim();
		if (!text) return;
		const id = `pending-${Date.now()}`;
		added.push({ id, text });
		draft = '';
		adding = false;
		if (!(await send({ action: 'add', text }))) draft = text;
		added = added.filter((a) => a.id !== id);
	}

	// A long press offers to remove an item instead of ticking it off.
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pressedLong = false;
	function pressStart(id: string) {
		clearTimeout(timer);
		pressedLong = false;
		timer = setTimeout(() => {
			pressedLong = true;
			removing = id;
		}, LONG_PRESS_MS);
	}
	function pressEnd() {
		clearTimeout(timer);
	}

	function focus(node: HTMLInputElement) {
		node.focus();
	}
</script>

<section class="shopping">
	<div class="head">
		<h2>Shopping</h2>
		{#if status.kind === 'stale' && status.reason === 'sign-in'}
			<a class="chip problem" href="/settings">Sign in needed</a>
		{:else if status.kind === 'stale'}
			<span class="chip problem">{status.waiting > 0 ? `Offline · ${status.waiting} to send` : 'Offline'}</span>
		{:else}
			<span class="chip">{toGet} to get</span>
		{/if}
	</div>

	{#if problem}<p class="message" role="alert">{problem}</p>{/if}
	{#if addedNote}<p class="note" role="status">{addedNote}</p>{/if}

	<ul
		style:grid-template-rows="repeat({gridRows}, {ROW}px)"
		style:row-gap="{ROW_GAP}px"
		style:grid-auto-columns={columns > 1 ? `calc((100% - ${(columns - 1) * 24}px) / ${columns})` : '100%'}
	>
		{#each visible as item (item.id)}
			<li class:flash={item.id in flashes} use:flash={flashes[item.id]}>
				{#if removing === item.id}
					<span class="text">{item.text}</span>
					<button class="danger" onclick={() => remove(item.id)}>Remove</button>
					<button class="quiet" onclick={() => (removing = null)}>Keep</button>
				{:else}
					<button
						class="tick"
						class:ticked={item.tickedOff}
						class:pending={item.pending}
						aria-pressed={item.tickedOff}
						aria-label="{item.tickedOff ? 'Untick' : 'Tick off'} {item.text}"
						onclick={() => toggle(item)}
						onpointerdown={() => pressStart(item.id)}
						onpointerup={pressEnd}
						onpointerleave={pressEnd}
						onpointercancel={pressEnd}
					>
						<span class="mark">
							{#if item.tickedOff}
								<svg
									width="26"
									height="26"
									viewBox="0 0 24 24"
									fill="none"
									style="stroke: var(--on-ink)"
									stroke-width="3"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg
								>
							{/if}
						</span>
						<span class="text">{item.text}</span>
					</button>
				{/if}
			</li>
		{/each}
		{#if more > 0}
			<li><a class="more" href={moreHref}>+{more} more</a></li>
		{/if}
	</ul>

	{#if adding}
		<form class="add" onsubmit={add}>
			<input bind:value={draft} placeholder="What do we need?" maxlength="200" aria-label="New item" use:focus />
			<button class="primary" type="submit" disabled={!draft.trim()}>Add</button>
			<button class="quiet" type="button" onclick={() => ((adding = false), (draft = ''))}>Cancel</button>
		</form>
	{:else}
		<div class="actions">
			<button class="add-button" onclick={() => (adding = true)}>
				<svg
					width="26"
					height="26"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.6"
					stroke-linecap="round"
					aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg
				>
				Add item
			</button>
			<button class="regulars-button" onclick={() => (choosingRegulars = true)}>
				<svg
					width="28"
					height="28"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path
						d="M21 13v2a3 3 0 0 1-3 3H3"
					/></svg
				>
				Quick Add
			</button>
		</div>
	{/if}
</section>

{#if choosingRegulars}<RegularsPanel onclose={regularsClosed} />{/if}

<style>
	.shopping {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 28px;
		border-radius: 28px;
		background: var(--card);
	}
	.head {
		height: 44px;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		margin: 0;
		font-size: 36px;
		font-weight: 700;
	}
	.chip {
		padding: 6px 16px;
		border-radius: 20px;
		background: var(--soft);
		font-size: 22px;
		font-weight: 600;
	}
	.chip.problem,
	.message {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}
	.note {
		background: var(--soft);
	}
	.message,
	.note {
		flex: none;
		margin: 0;
		padding: 10px 16px;
		border-radius: 14px;
		font-size: 22px;
		font-weight: 600;
	}

	ul {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-auto-flow: column;
		column-gap: 24px;
		align-content: start;
		overflow-x: hidden;
		overflow-y: auto;
	}
	li {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		border-radius: 16px;
	}
	.tick {
		flex: 1;
		min-width: 0;
		height: 64px;
		padding: 0;
		border: 0;
		background: none;
		display: flex;
		align-items: center;
		gap: 16px;
		text-align: left;
		touch-action: manipulation;
	}
	/* A 64px touch target around a 44px box. */
	.mark {
		width: 44px;
		height: 44px;
		margin: 0 10px;
		flex: none;
		box-sizing: border-box;
		border-radius: 12px;
		border: 3px solid var(--box);
		background: var(--card);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.ticked .mark {
		background: var(--ink);
	}
	.text {
		flex: 1;
		min-width: 0;
		font-size: 30px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ticked .text {
		color: var(--dim);
		text-decoration: line-through;
	}
	.pending {
		opacity: 0.6;
	}
	.more {
		height: 56px;
		flex: 1;
		border-radius: 16px;
		background: var(--soft);
		font-size: 24px;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.add,
	.actions {
		height: 72px;
		flex: none;
	}
	.actions {
		display: flex;
		gap: 16px;
	}
	.add-button {
		flex: 1;
	}
	.regulars-button {
		width: 420px;
		box-sizing: border-box;
		border: 0;
		border-radius: 22px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 26px;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}
	.add {
		display: flex;
		gap: 12px;
	}
	input {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding: 0 20px;
		border-radius: 22px;
		border: 2px solid var(--line);
		font: inherit;
		font-size: 26px;
	}
	.add-button {
		box-sizing: border-box;
		border-radius: 22px;
		border: 2px solid var(--line);
		background: var(--card);
		font-size: 26px;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}
	.primary,
	.quiet,
	.danger {
		flex: none;
		height: 64px;
		padding: 0 24px;
		border-radius: 20px;
		font-size: 24px;
		font-weight: 700;
	}
	.add .primary,
	.add .quiet {
		height: 72px;
	}
	.primary {
		border: 0;
		background: var(--ink);
		color: var(--on-ink);
	}
	.primary:disabled {
		opacity: 0.4;
	}
	.quiet {
		border: 2px solid var(--line);
		background: var(--card);
	}
	.danger {
		border: 0;
		background: var(--danger);
		color: var(--on-danger);
	}
</style>
