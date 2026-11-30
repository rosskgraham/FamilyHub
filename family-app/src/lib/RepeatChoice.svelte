<script lang="ts">
	// Swiping a repeating To-do (AB#120, mockup board D): Skip this one, saying the next date, or Stop repeating.
	// Cancel, or tapping elsewhere, leaves it as it was. A one-off is removed with Undo instead.
	import { dayTitle } from './repeats.ts';
	import Sheet from './Sheet.svelte';
	import type { ShownTodo, TodoList } from './todos.svelte.ts';

	let { list, todo, onclose }: { list: TodoList; todo: ShownTodo; onclose: () => void } = $props();

	const next = $derived(list.next(todo.id));
</script>

<Sheet label="{todo.text} repeats" {onclose}>
	<h2>{todo.text}</h2>
	<p class="rule">
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path
				d="M21 13v2a3 3 0 0 1-3 3H3"
			/>
		</svg>
		{todo.repeatWords}
	</p>
	<button
		class="skip"
		onclick={() => {
			list.skip(todo.id);
			onclose();
		}}
	>
		<span>Skip this one</span>
		{#if next}<span class="next">Next: {dayTitle(next)}</span>{/if}
	</button>
	<button
		class="stop"
		onclick={() => {
			list.stopRepeating(todo.id);
			onclose();
		}}
	>
		Stop repeating
	</button>
	<button class="cancel" onclick={onclose}>Cancel</button>
</Sheet>

<style>
	h2 {
		margin: 4px 0 0;
		font-size: 20px;
	}

	.rule {
		margin: 0 0 6px;
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 15px;
		color: var(--dim);
	}

	svg {
		width: 15px;
		height: 15px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.skip,
	.stop {
		min-height: 56px;
		padding: 6px 18px;
		border-radius: 16px;
		font-size: 17px;
		font-weight: 700;
		text-align: left;
	}

	.skip {
		border: none;
		background: var(--ink);
		color: var(--on-ink);
		display: flex;
		flex-direction: column;
		justify-content: center;
	}

	.next {
		font-size: 13px;
		font-weight: 600;
		opacity: 0.8;
	}

	.stop {
		border: 2px solid var(--danger);
		background: var(--card);
		color: var(--danger);
	}

	.cancel {
		height: 48px;
		border: none;
		background: none;
		color: var(--dim);
		font-size: 16px;
		font-weight: 600;
	}
</style>
