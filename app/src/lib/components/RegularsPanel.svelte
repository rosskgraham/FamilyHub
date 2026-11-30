<script lang="ts">
	import { onMount } from 'svelte';
	import { sendChange } from '#lib/quick-action.ts';
	import type { Suggestions } from '#lib/shopping.ts';

	let {
		onclose
	}: {
		/** Called with how many were added, or 0 for Cancel. */
		onclose: (added: number) => void;
	} = $props();

	const LONG_PRESS_MS = 600;

	let regulars = $state<Suggestions | null>(null);
	const planned = $derived(regulars?.planned ?? []);
	const nothing = $derived(regulars !== null && regulars.names.length === 0 && planned.length === 0);
	let ticked: string[] = $state([]);
	let stopping: string | null = $state(null);
	let problem: string | null = $state(null);
	let sending = $state(false);

	onMount(async () => {
		try {
			const response = await fetch('/api/shopping/regulars');
			if (!response.ok) throw new Error(`${response.status}`);
			regulars = await response.json();
		} catch {
			regulars = { planned: [], names: [], offline: true };
			problem = 'Couldn’t reach the Hub. Try again.';
		}
	});

	/**
	 * Ends the scrolling groups a third of the way down a row, above its words, when there's more below, so it's clear the panel scrolls (AB#107). The
	 * space it leaves goes above the buttons. Fitted again when the panel changes size or what it offers changes.
	 */
	function peek(groups: HTMLElement, offered: Suggestions) {
		void offered.names.length;
		const fit = () => {
			groups.style.maxHeight = '';
			const available = groups.clientHeight;
			if (groups.scrollHeight <= available) return;
			const top = groups.getBoundingClientRect().top - groups.scrollTop;
			const cuts = [...groups.querySelectorAll('li')].map((li) => {
				const tile = li.getBoundingClientRect();
				return tile.top - top + tile.height * 0.3;
			});
			const cut = cuts.filter((at) => at <= available).at(-1);
			if (cut !== undefined) groups.style.maxHeight = `${cut}px`;
		};
		const observer = new ResizeObserver(fit);
		observer.observe(groups.parentElement!);
		return () => observer.disconnect();
	}

	function toggle(name: string) {
		if (pressedLong) {
			pressedLong = false;
			return;
		}
		ticked = ticked.includes(name) ? ticked.filter((n) => n !== name) : [...ticked, name];
	}

	async function add() {
		// In the order the panel shows them: planned meals' ingredients, then the regulars.
		const names = [...planned.map((p) => p.name), ...(regulars?.names ?? [])].filter((n) => ticked.includes(n));
		if (names.length === 0) return;
		sending = true;
		problem = await sendChange('/api/shopping/regulars', { action: 'add', names });
		sending = false;
		if (!problem) onclose(names.length);
	}

	async function stopSuggesting(name: string) {
		stopping = null;
		problem = await sendChange('/api/shopping/regulars', { action: 'dont_suggest', name });
		if (problem || !regulars) return;
		regulars = { ...regulars, names: regulars.names.filter((n) => n !== name) };
		ticked = ticked.filter((n) => n !== name);
	}

	// A long press offers to stop suggesting a regular instead of ticking it.
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pressedLong = false;
	function pressStart(name: string) {
		clearTimeout(timer);
		pressedLong = false;
		timer = setTimeout(() => {
			pressedLong = true;
			stopping = name;
		}, LONG_PRESS_MS);
	}
	function pressEnd() {
		clearTimeout(timer);
	}
</script>

{#snippet mark(on: boolean)}
	<span class="mark">
		{#if on}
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
{/snippet}

<!-- A regular: tap to tick, or a long press to stop suggesting it. -->
{#snippet regular(name: string)}
	{@const on = ticked.includes(name)}
	<button
		class="tile"
		class:on
		aria-pressed={on}
		onclick={() => toggle(name)}
		onpointerdown={() => pressStart(name)}
		onpointerup={pressEnd}
		onpointerleave={pressEnd}
		onpointercancel={pressEnd}
	>
		{@render mark(on)}
		<span class="name">{name}</span>
	</button>
{/snippet}

<div class="backdrop" role="presentation">
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="regulars-title">
		<div class="head">
			<h2 id="regulars-title">Quick Add</h2>
			{#if regulars?.offline && regulars.names.length > 0}
				<span class="chip problem">Offline · the last ones fetched</span>
			{:else}
				<span class="hint">Tick what you need · long press to stop suggesting one</span>
			{/if}
		</div>

		{#if problem}<p class="message" role="alert">{problem}</p>{/if}

		{#if regulars === null}
			<div class="empty" aria-busy="true"></div>
		{:else if nothing}
			<div class="empty">
				<p class="big">Nothing to suggest yet</p>
				<p>Regulars show here once things on the list have been bought and ticked off.</p>
			</div>
		{:else if planned.length === 0}
			<ul class="grid" aria-label="Regulars">
				{#each regulars.names as name (name)}
					<li>{@render regular(name)}</li>
				{/each}
			</ul>
		{:else}
			<!-- Planned meals' ingredients first, all of them, so the panel scrolls; the regulars stay at up to 24 (AB#107). -->
			<div class="groups" {@attach (groups) => peek(groups, regulars!)}>
				<h3 id="planned-title">For planned meals</h3>
				<ul class="grid grouped" aria-labelledby="planned-title">
					{#each planned as ingredient (ingredient.name)}
						{@const on = ticked.includes(ingredient.name)}
						<li>
							<button
								class="tile"
								class:on
								aria-pressed={on}
								aria-label="{ingredient.name}, {ingredient.for}"
								onclick={() => toggle(ingredient.name)}
							>
								{@render mark(on)}
								<span class="words">
									<span class="name">{ingredient.name}</span>
									<span class="for">{ingredient.for}</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if regulars.names.length > 0}
					<h3 id="regulars-group">Regulars</h3>
					<ul class="grid grouped" aria-labelledby="regulars-group">
						{#each regulars.names as name (name)}
							<li>{@render regular(name)}</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}

		<div class="foot">
			<button class="quiet" onclick={() => onclose(0)}>Cancel</button>
			<button class="primary" disabled={ticked.length === 0 || sending} onclick={add}>
				{ticked.length > 0 ? `Add ${ticked.length} to Shopping` : 'Add to Shopping'}
			</button>
		</div>

		{#if stopping}
			<div class="confirm" role="alertdialog" aria-labelledby="stop-title" aria-describedby="stop-why">
				<div class="ask">
					<p id="stop-title" class="big">Stop suggesting {stopping}?</p>
					<p id="stop-why">It comes back if anyone adds it to the list again.</p>
					<div class="buttons">
						<button class="quiet" onclick={() => (stopping = null)}>Keep</button>
						<button class="danger" onclick={() => stopSuggesting(stopping!)}>Stop suggesting</button>
					</div>
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 5;
		background: rgb(0 0 0 / 0.45);
	}
	.panel {
		position: absolute;
		inset: 32px;
		box-sizing: border-box;
		padding: 36px;
		border-radius: 28px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 22px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	.head {
		flex: none;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 24px;
	}
	h2 {
		margin: 0;
		font-size: 48px;
		font-weight: 700;
		line-height: 1.1;
	}
	.hint {
		font-size: 24px;
		color: var(--dim);
	}
	.chip {
		padding: 6px 16px;
		border-radius: 20px;
		font-size: 22px;
		font-weight: 600;
	}
	.chip.problem,
	.message {
		background: var(--warn-bg);
		color: var(--warn-fg);
	}
	.message {
		flex: none;
		margin: 0;
		padding: 10px 16px;
		border-radius: 14px;
		font-size: 22px;
		font-weight: 600;
	}

	.grid {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		grid-template-rows: repeat(6, minmax(0, 1fr));
		gap: 12px;
	}
	li {
		min-width: 0;
		display: flex;
	}

	/* With planned meals' ingredients, two groups that scroll, their tiles the height board C gives them. */
	.groups {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	h3 {
		margin: 0;
		font-size: 24px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--dim);
	}
	.grid.grouped {
		flex: none;
		grid-template-rows: none;
		grid-auto-rows: 104px;
	}
	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.for {
		font-size: 20px;
		color: var(--dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tile {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding: 0 20px;
		border-radius: 18px;
		border: 3px solid transparent;
		background: var(--soft);
		display: flex;
		align-items: center;
		gap: 18px;
		text-align: left;
		touch-action: manipulation;
	}
	.tile.on {
		border-color: var(--ink);
		background: var(--card);
	}
	.mark {
		width: 40px;
		height: 40px;
		flex: none;
		box-sizing: border-box;
		border-radius: 10px;
		border: 3px solid var(--box);
		background: var(--card);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.on .mark {
		border-color: var(--ink);
		background: var(--ink);
	}
	.name {
		flex: 1;
		min-width: 0;
		font-size: 28px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.empty {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		color: var(--dim);
		font-size: 28px;
		text-align: center;
	}
	.empty p,
	.ask p {
		margin: 0;
	}
	.big {
		font-size: 40px;
		font-weight: 700;
		color: var(--ink);
	}

	.foot {
		flex: none;
		/* At the bottom, when the groups end early to show part of a row. */
		margin-top: auto;
		display: flex;
		justify-content: flex-end;
		gap: 14px;
	}
	.primary,
	.quiet,
	.danger {
		height: 72px;
		padding: 0 36px;
		border-radius: 36px;
		font-size: 26px;
		font-weight: 700;
	}
	.primary {
		padding: 0 44px;
		border: 0;
		background: var(--ink);
		color: var(--on-ink);
	}
	.primary:disabled {
		opacity: 0.4;
	}
	.quiet {
		border: 0;
		background: var(--soft);
		color: var(--ink);
	}
	.danger {
		border: 0;
		background: var(--danger);
		color: var(--on-danger);
	}

	.confirm {
		position: absolute;
		inset: 0;
		border-radius: 28px;
		background: rgb(0 0 0 / 0.35);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.ask {
		width: 900px;
		box-sizing: border-box;
		padding: 40px 48px;
		border: 4px solid var(--ink);
		border-radius: 36px;
		background: var(--card);
		display: flex;
		flex-direction: column;
		gap: 16px;
		font-size: 28px;
		color: var(--dim);
	}
	.buttons {
		margin-top: 16px;
		display: flex;
		justify-content: flex-end;
		gap: 14px;
	}
</style>
