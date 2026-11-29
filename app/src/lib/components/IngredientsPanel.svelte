<script lang="ts">
	import { sendChange } from '#lib/quick-action.ts';
	import { onTheList, type ShoppingItem } from '#lib/shopping.ts';
	import { formatDayMonth, formatWeekday } from '#lib/time.ts';

	let {
		name,
		ingredients,
		date,
		shopping,
		onclose
	}: {
		/** The meal's name. */
		name: string;
		/** Its ingredients, in its order. */
		ingredients: string[];
		/** The day it's planned for, when opened from that day's basket. */
		date?: string;
		/** The Shopping list as the Hub has it, adds still waiting included, offline too. */
		shopping: ShoppingItem[];
		/** Called with how many were added, or 0 for Cancel. */
		onclose: (added: number) => void;
	} = $props();

	// Each ingredient by its place, so a meal with the same one twice ticks each on its own.
	let ticked: number[] = $state([]);
	let problem: string | null = $state(null);
	let sending = $state(false);

	const listed = $derived(onTheList(shopping));
	// What's ticked, leaving out any that have gone on the list since, such as from a phone.
	const chosen = $derived(ingredients.filter((name, i) => ticked.includes(i) && !listed(name)));

	function toggle(index: number) {
		ticked = ticked.includes(index) ? ticked.filter((i) => i !== index) : [...ticked, index];
	}

	async function add() {
		const names = chosen;
		if (names.length === 0) return;
		sending = true;
		problem = await sendChange('/api/shopping/add', { names });
		sending = false;
		if (!problem) onclose(names.length);
	}
</script>

<div class="backdrop" role="presentation">
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="ingredients-title">
		<div class="head">
			{#if date}<p class="day">{formatWeekday(date, 'long')} {formatDayMonth(date)}</p>{/if}
			<h2 id="ingredients-title">{name}</h2>
			<p class="hint">Tick what you need to buy.</p>
		</div>

		{#if problem}<p class="message" role="alert">{problem}</p>{/if}

		<ul>
			{#each ingredients as ingredient, i (i)}
				{@const on = listed(ingredient)}
				{@const checked = !on && ticked.includes(i)}
				<li>
					<label class:checked class:on>
						<input type="checkbox" {checked} disabled={on} onchange={() => toggle(i)} />
						<span class="name">{ingredient}</span>
						{#if on}<span class="chip">On the list</span>{/if}
					</label>
				</li>
			{/each}
		</ul>

		<div class="foot">
			<button class="quiet" onclick={() => onclose(0)}>Cancel</button>
			<button class="primary" disabled={chosen.length === 0 || sending} onclick={add}>
				{chosen.length > 0 ? `Add ${chosen.length} to Shopping` : 'Add to Shopping'}
			</button>
		</div>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 6;
		background: rgb(0 0 0 / 0.45);
	}
	.panel {
		position: absolute;
		top: 72px;
		bottom: 72px;
		left: calc(50% - 600px);
		width: 1200px;
		box-sizing: border-box;
		padding: 36px;
		border-radius: 28px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 24px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	.head {
		flex: none;
	}
	.head p {
		margin: 0;
	}
	.day {
		font-size: 24px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--dim);
	}
	h2 {
		margin: 0;
		font-size: 48px;
		font-weight: 700;
		line-height: 1.15;
	}
	.hint {
		margin-top: 6px !important;
		font-size: 24px;
		color: var(--dim);
	}
	.message {
		flex: none;
		margin: 0;
		padding: 10px 16px;
		border-radius: 14px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 22px;
		font-weight: 600;
	}

	/* Rows share the height, up to 96px each, and scroll once they're down to 80px. */
	ul {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
		overflow-y: auto;
	}
	li {
		flex: 1 0 80px;
		max-height: 96px;
		display: flex;
	}
	label {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding: 0 24px;
		border-radius: 18px;
		border: 3px solid transparent;
		background: var(--soft);
		display: flex;
		align-items: center;
		gap: 22px;
		touch-action: manipulation;
	}
	label.checked {
		border-color: var(--ink);
		background: var(--card);
	}
	input {
		width: 44px;
		height: 44px;
		margin: 0;
		flex: none;
		accent-color: var(--ink);
	}
	.name {
		flex: 1;
		min-width: 0;
		font-size: 32px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.on .name {
		color: var(--dim);
	}
	.chip {
		flex: none;
		height: 44px;
		box-sizing: border-box;
		padding: 0 18px;
		border-radius: 22px;
		background: var(--card);
		color: var(--ink);
		font-size: 22px;
		font-weight: 700;
		display: flex;
		align-items: center;
	}

	.foot {
		flex: none;
		display: flex;
		justify-content: flex-end;
		gap: 14px;
	}
	.primary,
	.quiet {
		height: 72px;
		padding: 0 36px;
		border: 0;
		border-radius: 36px;
		font-size: 26px;
		font-weight: 700;
	}
	.primary {
		padding: 0 44px;
		background: var(--ink);
		color: var(--on-ink);
	}
	.primary:disabled {
		opacity: 0.4;
	}
	.quiet {
		background: var(--soft);
		color: var(--ink);
	}
</style>
