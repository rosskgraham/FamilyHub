<script lang="ts">
	// Adding or changing a To-do (AB#120, mockup boards B and C): the text, then Date and Repeat as rows to tap.
	// The date comes from the phone's own date picker. A repeat is one of the presets, worded from the date (C); a
	// repeat needs a date, so picking one fills in today if there's none, and taking the date off stops the repeat.
	// Add or Save sends it all in one add_todo or edit_todo.
	import Sheet from './Sheet.svelte';
	import {
		dayTitle,
		describeRepeat,
		presets,
		repeatFor,
		weeklyDays,
		WEEKDAYS,
		withDays,
		type Weekday
	} from './repeats.ts';
	import { MOST_TEXT } from './synced.svelte.ts';
	import type { ShownTodo, TodoList } from './todos.svelte.ts';

	let {
		list,
		todo = null,
		picking = false,
		onclose
	}: {
		list: TodoList;
		/** The To-do being changed, or null for a new one. */
		todo?: ShownTodo | null;
		/** Opens on the repeats (board C), for tests and screenshots. */
		picking?: boolean;
		onclose: () => void;
	} = $props();

	// Each starts from the To-do's, then is the person's to change.
	// svelte-ignore state_referenced_locally
	let text = $state(todo?.text ?? '');
	// svelte-ignore state_referenced_locally
	let due: string | null = $state(todo?.due ?? null);
	// svelte-ignore state_referenced_locally
	let repeat: string | null = $state(todo?.repeat ?? null);
	// svelte-ignore state_referenced_locally
	let view: 'fields' | 'repeat' = $state(picking ? 'repeat' : 'fields');

	// The date the repeats are worded from: the date picked, or today.
	const from = $derived(due ?? list.today);
	const choices = $derived.by(() => {
		const offered = presets(from);
		// A repeat set elsewhere that isn't one of these, such as every 2 weeks on two days, stays offered.
		const weekly = weeklyDays(repeat);
		if (repeat && !weekly && !offered.some((preset) => preset.repeat === repeat)) {
			offered.splice(1, 0, { label: describeRepeat(repeat, from), repeat });
		}
		return offered;
	});
	// The days of a weekly repeat, when that's the one picked.
	const days: Weekday[] = $derived(weeklyDays(repeat) ?? []);
	const DAY_LETTERS: Record<Weekday, string> = { MO: 'M', TU: 'T', WE: 'W', TH: 'T', FR: 'F', SA: 'S', SU: 'S' };
	const DAY_NAMES: Record<Weekday, string> = {
		MO: 'Monday',
		TU: 'Tuesday',
		WE: 'Wednesday',
		TH: 'Thursday',
		FR: 'Friday',
		SA: 'Saturday',
		SU: 'Sunday'
	};

	function choose(chosen: string | null) {
		repeat = chosen;
		if (chosen && !due) due = list.today;
	}

	function toggleDay(day: Weekday) {
		const weekly = choices.find((choice) => weeklyDays(choice.repeat))!.repeat!;
		const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
		// The last day can't be taken off: a weekly repeat is on at least one.
		if (next.length) choose(withDays(weekly, next));
	}

	function setDate(value: string) {
		due = value || null;
		// A repeat never names a day the date isn't on: a weekly one moves to the new day, or gains it.
		if (!due) repeat = null;
		else if (repeat) repeat = repeatFor(repeat, due);
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		const fields = { text, due, repeat };
		if (todo ? list.edit(todo.id, fields) || fields.text.trim() : list.add(fields)) onclose();
	}
</script>

<Sheet label={view === 'repeat' ? 'Repeat' : todo ? 'Change To-do' : 'New To-do'} {onclose}>
	{#if view === 'fields'}
		<form onsubmit={save}>
			<div class="head">
				<h2>{todo ? 'Change To-do' : 'New To-do'}</h2>
				<button type="button" class="quiet" onclick={onclose}>Cancel</button>
			</div>
			<input
				class="field"
				aria-label="To-do"
				placeholder="What needs doing?"
				bind:value={text}
				maxlength={MOST_TEXT}
				enterkeyhint="done"
				autocomplete="off"
				{@attach (input) => {
					if (!todo) input.focus();
				}}
			/>
			<div class="row">
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
				</svg>
				<span class="name">Date</span>
				<span class="value">{due ? dayTitle(due) : 'None'}</span>
				<!-- The phone's own date picker opens on a tap anywhere on the row. -->
				<input
					class="picker"
					type="date"
					aria-label="Date"
					value={due ?? ''}
					onchange={(event) => setDate(event.currentTarget.value)}
				/>
				{#if due}
					<button type="button" class="clear" aria-label="No date" onclick={() => setDate('')}>×</button>
				{:else}
					<span class="more" aria-hidden="true">›</span>
				{/if}
			</div>
			<button type="button" class="row" onclick={() => (view = 'repeat')}>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path
						d="M21 13v2a3 3 0 0 1-3 3H3"
					/>
				</svg>
				<span class="name">Repeat</span>
				<span class="value">{repeat ? describeRepeat(repeat, from) : 'Doesn’t repeat'}</span>
				<span class="more" aria-hidden="true">›</span>
			</button>
			<button class="button primary" disabled={!text.trim()}>{todo ? 'Save' : 'Add'}</button>
		</form>
	{:else}
		<div class="head">
			<div>
				<h2>Repeat</h2>
				<p class="from">From {dayTitle(from)}</p>
			</div>
			<button class="quiet" onclick={() => (view = 'fields')}>Back</button>
		</div>
		<div class="choices" role="radiogroup" aria-label="Repeat">
			{#each choices as choice (choice.label)}
				{@const weekly = weeklyDays(choice.repeat) !== null}
				{@const on = weekly ? weeklyDays(repeat) !== null : repeat === choice.repeat}
				<div class="choice" class:on>
					<button role="radio" aria-checked={on} onclick={() => choose(weekly && on ? repeat : choice.repeat)}>
						<span class="dot" aria-hidden="true"></span>
						{weekly && on && repeat ? describeRepeat(repeat, from) : choice.label}
					</button>
					{#if weekly}
						<div class="days" role="group" aria-label="Days of the week">
							{#each WEEKDAYS as day (day)}
								<button
									class="day"
									aria-label={DAY_NAMES[day]}
									aria-pressed={on && days.includes(day)}
									onclick={() => toggleDay(day)}
								>
									{DAY_LETTERS[day]}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<button class="button primary" onclick={() => (view = 'fields')}>Done</button>
	{/if}
</Sheet>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	h2 {
		margin: 0;
		font-size: 20px;
	}

	.from {
		margin: 0;
		font-size: 14px;
		color: var(--dim);
	}

	.quiet {
		height: 44px;
		padding: 0 8px;
		border: none;
		background: none;
		color: var(--dim);
		font-size: 16px;
		font-weight: 600;
	}

	.field {
		border-color: var(--ink);
	}

	.row {
		position: relative;
		min-height: 52px;
		box-sizing: border-box;
		padding: 6px 14px;
		border: none;
		border-radius: 14px;
		background: var(--soft);
		color: var(--ink);
		font-size: 16px;
		display: flex;
		align-items: center;
		gap: 12px;
		text-align: left;
	}

	.row svg {
		flex: none;
		width: 20px;
		height: 20px;
		fill: none;
		stroke: var(--dim);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.name {
		flex: 1;
		color: var(--dim);
	}

	.value {
		font-weight: 700;
		text-align: right;
	}

	.more {
		font-size: 18px;
		color: var(--dim);
	}

	/* Over the whole row, but not the clear button, so a tap opens the phone's date picker. */
	.picker {
		position: absolute;
		inset: 0;
		width: 100%;
		opacity: 0;
		border: none;
	}

	.clear {
		position: relative;
		z-index: 1;
		width: 32px;
		height: 32px;
		margin-right: -6px;
		border: none;
		border-radius: 16px;
		background: none;
		color: var(--dim);
		font-size: 22px;
		line-height: 1;
	}

	.button {
		height: 52px;
	}

	.button:disabled {
		opacity: 0.5;
	}

	.choices {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.choice {
		border-radius: 14px;
	}

	.choice.on {
		background: var(--soft);
	}

	.choice > button {
		width: 100%;
		min-height: 50px;
		padding: 6px 12px;
		border: none;
		background: none;
		color: var(--ink);
		font-size: 17px;
		font-weight: 600;
		text-align: left;
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.choice.on > button {
		font-weight: 700;
	}

	.dot {
		flex: none;
		width: 22px;
		height: 22px;
		box-sizing: border-box;
		border-radius: 50%;
		border: 2px solid var(--box);
	}

	.choice.on .dot {
		border: 7px solid var(--ink);
	}

	.days {
		display: flex;
		gap: 5px;
		padding: 0 12px 10px 48px;
	}

	.day {
		width: 34px;
		height: 34px;
		box-sizing: border-box;
		border-radius: 17px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--dim);
		font-size: 14px;
		font-weight: 700;
	}

	.day[aria-pressed='true'] {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--on-ink);
	}
</style>
