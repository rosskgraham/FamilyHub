<script lang="ts">
	import { dueWords, type Todo } from '#lib/todos.ts';
	import { formatDayMonth, formatWeekday, type DayKey } from '#lib/time.ts';
	import RepeatIcon from './RepeatIcon.svelte';

	let {
		todo,
		today,
		onskip,
		onstop,
		onkeep
	}: {
		/** A repeating To-do, not done: its date is the occurrence Skip this one skips. */
		todo: Todo;
		today: DayKey;
		onskip: () => void;
		onstop: () => void;
		onkeep: () => void;
	} = $props();

	const day = (date: DayKey) => `${formatWeekday(date, 'long')} ${formatDayMonth(date)}`;
</script>

<!-- A long press on a repeating To-do (AB#121, board G): Skip this one, Stop repeating or Keep. Edit comes with AB#122. -->
<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onkeep()}>
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="repeat-press-title">
		<h2 id="repeat-press-title">{todo.text}</h2>
		<p class="repeat">
			<RepeatIcon size={26} />{todo.repeatWords}{#if todo.due}&nbsp;· {dueWords(todo.due, today)}{/if}
		</p>
		<button class="skip" onclick={onskip}>
			<span>Skip this one</span>
			{#if todo.next}<span class="next">Next: {day(todo.next)}</span>{/if}
		</button>
		<button class="stop" onclick={onstop}>Stop repeating</button>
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
	.repeat {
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
