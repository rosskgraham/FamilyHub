<script lang="ts">
	import { sendChange } from '#lib/quick-action.ts';
	import { lateness, type Todo, type TodoChange } from '#lib/todos.ts';
	import type { DayKey } from '#lib/time.ts';
	import RepeatIcon from './RepeatIcon.svelte';
	import TodoPanel from './TodoPanel.svelte';
	import TodoPress from './TodoPress.svelte';

	let {
		todo,
		today,
		showLate = false,
		showRepeat = false,
		onproblem
	}: {
		todo: Todo;
		today: DayKey;
		/** Say how late an overdue To-do is, such as "3 days late". */
		showLate?: boolean;
		/** Say a repeating To-do's repeat in words under its text, as the To-dos Section does (board F). */
		showRepeat?: boolean;
		/** What to tell the Household when a change didn't reach the Hub. */
		onproblem: (problem: string | null) => void;
	} = $props();

	// The tick shows straight away, and is undone if the change doesn't reach the Hub.
	let ticking: boolean | null = $state(null);
	const tickedOff = $derived(ticking ?? todo.tickedOff);
	const late = $derived(showLate && !tickedOff && todo.due !== null && todo.due < today);
	const repeating = $derived(todo.repeat !== null && todo.due !== null);

	async function send(change: TodoChange) {
		const problem = await sendChange('/api/todos', change);
		onproblem(problem);
		return problem;
	}

	async function toggle() {
		if (pressedLong) {
			pressedLong = false;
			return;
		}
		ticking = !tickedOff;
		// A repeating To-do's tick says which occurrence it's for, so a tick on a phone as well doesn't move it on twice.
		const occurrence = ticking && repeating ? { occurrence: todo.due! } : {};
		await send({ action: 'tick', id: todo.id, tickedOff: ticking, ...occurrence });
		ticking = null;
	}

	// A long press asks what to do instead of ticking the To-do off (board G): Edit (AB#122), then Skip this one or Stop
	// repeating for a repeating one, or Remove for a one-off, or Keep. In a To-do's 10 minutes done it can't be edited:
	// a one-off just ticked off offers Remove or Keep, and a repeating one just done offers nothing.
	const LONG_PRESS_MS = 600;
	let offering = $state(false);
	let editing = $state(false);
	let removed = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pressedLong = false;
	function pressStart() {
		clearTimeout(timer);
		pressedLong = false;
		timer = setTimeout(() => {
			pressedLong = true;
			offering = !(repeating && tickedOff);
		}, LONG_PRESS_MS);
	}
	function pressEnd() {
		clearTimeout(timer);
	}

	/** Takes the To-do off the screen at once, and puts it back if the change didn't reach the Hub. */
	async function takeOff(change: TodoChange) {
		offering = false;
		removed = true;
		if (await send(change)) removed = false;
	}

	const remove = () => takeOff({ action: 'remove', id: todo.id });
	const stopRepeating = () => takeOff({ action: 'stop-repeating', id: todo.id });
	function edit() {
		offering = false;
		editing = true;
	}
	async function skip() {
		offering = false;
		await send({ action: 'skip', id: todo.id, occurrence: todo.due! });
	}
</script>

{#if removed}
	<!-- Gone until the list reloads without it. -->
{:else}
	{#if offering}
		<TodoPress
			{todo}
			{today}
			onedit={tickedOff ? undefined : edit}
			onskip={skip}
			onstop={stopRepeating}
			onremove={remove}
			onkeep={() => (offering = false)}
		/>
	{/if}
	{#if editing}
		<TodoPanel {todo} {today} onclose={() => (editing = false)} />
	{/if}
	<button
		class="todo"
		class:ticked={tickedOff}
		aria-pressed={tickedOff}
		aria-label="{tickedOff ? 'Untick' : 'Tick off'} {todo.text}"
		onclick={toggle}
		onpointerdown={pressStart}
		onpointerup={pressEnd}
		onpointerleave={pressEnd}
		onpointercancel={pressEnd}
	>
		<span class="mark">
			{#if tickedOff}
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
		<span class="words">
			<span class="text">{todo.text}</span>
			{#if showRepeat && todo.repeatWords}
				<span class="repeat"><RepeatIcon />{todo.repeatWords}</span>
			{/if}
		</span>
		{#if late}<span class="late">{lateness(todo.due!, today)}</span>{/if}
	</button>
{/if}

<style>
	.todo {
		width: 100%;
		min-width: 0;
		min-height: 64px;
		padding: 0;
		border: 0;
		background: none;
		display: flex;
		align-items: center;
		gap: 16px;
		text-align: left;
		touch-action: manipulation;
	}
	/* A 64px touch target around a 44px box, as on the Shopping list. */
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
	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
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
	/* The repeat in words, under the text (board F). */
	.repeat {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 21px;
		color: var(--dim);
		white-space: nowrap;
		overflow: hidden;
	}
	.ticked .text {
		color: var(--dim);
		text-decoration: line-through;
	}
	.late {
		flex: none;
		padding: 6px 14px;
		border-radius: 16px;
		background: var(--warn-bg);
		color: var(--warn-fg);
		font-size: 22px;
		font-weight: 700;
	}
</style>
