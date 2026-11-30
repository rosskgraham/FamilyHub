<script lang="ts">
	import { dueWords, type Todo } from '#lib/todos.ts';
	import { formatDayMonth, formatWeekday, type DayKey } from '#lib/time.ts';
	import RepeatIcon from './RepeatIcon.svelte';

	let {
		todo,
		today,
		onedit,
		onskip,
		onstop,
		onremove,
		onkeep
	}: {
		/** The To-do long pressed. A repeating one isn't done: its date is the occurrence Skip this one skips. */
		todo: Todo;
		today: DayKey;
		/** Edit, or none for a one-off just ticked off, which can only be removed or kept. */
		onedit?: () => void;
		onskip: () => void;
		onstop: () => void;
		onremove: () => void;
		onkeep: () => void;
	} = $props();

	const repeating = $derived(todo.repeat !== null && todo.due !== null);
	const day = (date: DayKey) => `${formatWeekday(date, 'long')} ${formatDayMonth(date)}`;
</script>

<!-- A long press on a To-do (board G): Edit (AB#122), then for a repeating one Skip this one, Stop repeating or Keep, and
     for a one-off Remove or Keep. Keep, or a tap outside, changes nothing. -->
<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onkeep()}>
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="todo-press-title">
		<h2 id="todo-press-title">{todo.text}</h2>
		{#if repeating}
			<p class="about">
				<RepeatIcon size={26} />{todo.repeatWords}&nbsp;· {dueWords(todo.due!, today)}
			</p>
		{:else if todo.due && !todo.tickedOff}
			<p class="about">{dueWords(todo.due, today)}</p>
		{/if}
		{#if onedit}
			<button class="edit" onclick={onedit}>
				<svg
					width="30"
					height="30"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg
				>
				Edit
			</button>
		{/if}
		{#if repeating}
			<button class="skip" onclick={onskip}>
				<span>Skip this one</span>
				{#if todo.next}<span class="next">Next: {day(todo.next)}</span>{/if}
			</button>
			<button class="stop" onclick={onstop}>Stop repeating</button>
		{:else}
			<button class="stop" onclick={onremove}>Remove</button>
		{/if}
		<button class="keep" onclick={onkeep}>Keep</button>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 5;
		background: rgb(0 0 0 / 0.45);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.panel {
		box-sizing: border-box;
		width: 760px;
		padding: 40px;
		border-radius: 28px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 16px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	h2 {
		margin: 0;
		font-size: 44px;
		font-weight: 700;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.about {
		margin: 0 0 8px;
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 26px;
		color: var(--dim);
	}
	button {
		box-sizing: border-box;
		height: 88px;
		padding: 0 28px;
		border-radius: 22px;
		font-size: 30px;
		font-weight: 700;
		text-align: left;
	}
	.edit {
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.skip {
		border: 0;
		background: var(--ink);
		color: var(--on-ink);
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 2px;
	}
	.next {
		font-size: 22px;
		font-weight: 600;
		opacity: 0.8;
	}
	.stop {
		border: 2px solid var(--danger);
		background: var(--card);
		color: var(--danger);
	}
	.keep {
		height: 80px;
		border: 0;
		background: var(--soft);
		color: var(--ink);
		text-align: center;
	}
</style>
