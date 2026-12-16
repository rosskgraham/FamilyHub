<script lang="ts">
	// Regulars on a phone (AB#111, design/mockups/family-app screens AH and AI): the usual items, best first, to add
	// in a few taps. Nothing starts ticked; Add N to Shopping, at the bottom where a thumb reaches, adds each ticked one
	// as its own item and goes back to the list. A long press stops suggesting one straight away, with Undo, as a
	// swipe-remove does on the list; dont_suggest is sent once the Undo has gone. With no signal it shows the regulars
	// last fetched, less anything on the list, and the adds wait with the other changes.
	//
	// Back closes it through an entry in the history (SvelteKit's shallow routing, page.state.regulars), as the Shop
	// picker does, so Back doesn't leave the app.
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import type { Attachment } from 'svelte/attachments';
	import type { ShoppingList } from './shopping.svelte.ts';

	let { list, open = $bindable(false) }: { list: ShoppingList; open?: boolean } = $props();

	// Android's long press, and how far a finger can drift and still be holding.
	const HOLD_FOR = 500;
	const DRIFT = 8;

	const ticked = new SvelteSet<string>();
	// Only those still offered count, as one can go on the list from elsewhere while the page is open.
	const picked = $derived(list.regulars.filter((name) => ticked.has(name)));

	function close() {
		if (!open) return;
		open = false;
		if (page.state.regulars) history.back();
	}

	// Set once page.state has shown the history's entry for the open page, so Back taking it away is noticed.
	let seen = false;
	$effect(() => {
		if (page.state.regulars) seen = true;
		else if (seen) {
			seen = false;
			open = false;
		}
	});

	function add() {
		if (list.addRegulars(picked)) close();
	}

	function toggle(name: string) {
		if (ticked.has(name)) ticked.delete(name);
		else ticked.add(name);
	}

	/** A long press on a row stops suggesting it; the tap that ends a long press doesn't tick it. */
	function stopOnHold(name: string): Attachment<HTMLElement> {
		return (row) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			let start: { x: number; y: number } | null = null;
			let held = false;
			const cancel = () => {
				clearTimeout(timer);
				start = null;
			};
			const down = (event: PointerEvent) => {
				held = false;
				start = { x: event.clientX, y: event.clientY };
				timer = setTimeout(() => {
					held = true;
					ticked.delete(name);
					navigator.vibrate?.(20);
					list.stopSuggesting(name);
				}, HOLD_FOR);
			};
			const move = (event: PointerEvent) => {
				if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRIFT) cancel();
			};
			const click = (event: MouseEvent) => {
				if (!held) return;
				held = false;
				event.preventDefault();
				event.stopImmediatePropagation();
			};
			const menu = (event: Event) => event.preventDefault();
			row.addEventListener('pointerdown', down);
			row.addEventListener('pointermove', move);
			row.addEventListener('pointerup', cancel);
			row.addEventListener('pointercancel', cancel);
			row.addEventListener('pointerleave', cancel);
			row.addEventListener('click', click, true);
			row.addEventListener('contextmenu', menu);
			return () => {
				cancel();
				row.removeEventListener('pointerdown', down);
				row.removeEventListener('pointermove', move);
				row.removeEventListener('pointerup', cancel);
				row.removeEventListener('pointercancel', cancel);
				row.removeEventListener('pointerleave', cancel);
				row.removeEventListener('click', click, true);
				row.removeEventListener('contextmenu', menu);
			};
		};
	}
</script>

<div class="regulars" role="dialog" aria-label="Regulars">
	<header>
		<button class="back" aria-label="Back to the list" onclick={close}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
		</button>
		<div>
			<h1>Regulars</h1>
			<p class="hint">Long press to stop suggesting one</p>
		</div>
	</header>

	{#if list.regulars.length}
		<ul>
			{#each list.regulars as name (name)}
				<li>
					<button
						class="row"
						role="checkbox"
						aria-checked={ticked.has(name)}
						onclick={() => toggle(name)}
						{@attach stopOnHold(name)}
					>
						<span class="mark" aria-hidden="true">{ticked.has(name) ? '✓' : ''}</span>
						<span class="name">{name}</span>
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<div class="empty">
			<p><b>Nothing to suggest</b>Regulars come from what's been bought in the last 12 weeks.</p>
		</div>
	{/if}

	{#if list.stopped}
		<div class="toast" role="status">
			<span>Stopped suggesting {list.stopped}</span>
			<button onclick={() => list.undo()}>Undo</button>
		</div>
	{/if}

	<div class="foot">
		<button class="button primary" disabled={!picked.length} onclick={add}>
			{picked.length ? `Add ${picked.length} to Shopping` : 'Add to Shopping'}
		</button>
	</div>
</div>

<style>
	/* The whole phone, over the tabs, as boards AH and AI have it. */
	.regulars {
		position: fixed;
		inset: 0;
		z-index: 4;
		background: var(--bg);
		display: flex;
		flex-direction: column;
	}

	header {
		flex: none;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 18px 16px 8px 8px;
	}

	.back {
		width: 48px;
		height: 48px;
		border: none;
		border-radius: 24px;
		background: none;
		display: grid;
		place-items: center;
	}

	.back svg {
		width: 26px;
		height: 26px;
		fill: none;
		stroke: var(--ink);
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	h1 {
		margin: 0;
		font-size: 30px;
		line-height: 1.1;
	}

	.hint {
		margin: 0;
		font-size: 15px;
		font-weight: 600;
		color: var(--dim);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 4px 8px 16px;
		flex: 1;
		overflow-y: auto;
	}

	.row {
		width: 100%;
		min-height: 56px;
		padding: 0 12px;
		border: none;
		border-radius: 14px;
		background: none;
		color: var(--ink);
		display: flex;
		align-items: center;
		gap: 16px;
		text-align: left;
		/* No text selection or callout on a long press. */
		user-select: none;
		-webkit-touch-callout: none;
	}

	.row:active {
		background: var(--soft);
	}

	.mark {
		flex: none;
		width: 30px;
		height: 30px;
		box-sizing: border-box;
		border-radius: 9px;
		border: 2.5px solid var(--box);
		display: grid;
		place-items: center;
		color: var(--on-ink);
		font-size: 18px;
		line-height: 1;
	}

	.row[aria-checked='true'] .mark {
		background: var(--ink);
		border-color: var(--ink);
	}

	.name {
		font-size: 18px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.empty {
		flex: 1;
		display: grid;
		place-items: center;
		padding: 32px;
		text-align: center;
	}

	.empty p {
		margin: 0;
		font-size: 18px;
		color: var(--dim);
	}

	.empty b {
		display: block;
		margin-bottom: 6px;
		font-size: 22px;
		color: var(--ink);
	}

	.toast {
		margin: 0 16px 12px;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.toast button {
		border: none;
		background: none;
		color: inherit;
		font-size: 16px;
		font-weight: 700;
		text-decoration: underline;
		padding: 4px 0 4px 12px;
	}

	.foot {
		flex: none;
		padding: 14px 16px;
		border-top: 1px solid var(--line);
		background: var(--bg);
	}

	.foot .button {
		width: 100%;
		height: 56px;
		justify-content: center;
	}

	.foot .button:disabled {
		opacity: 0.5;
	}
</style>
