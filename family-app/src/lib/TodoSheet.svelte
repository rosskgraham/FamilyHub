<script lang="ts">
	// Adding or changing a To-do (AB#120, mockup boards B and C): the text, then Date and Repeat as rows to tap.
	// The date comes from the phone's own date picker. A repeat is one of the presets, worded from the date (C), or
	// every N days, weeks or months (AB#171, board AG), below them; a
	// repeat needs a date, so picking one fills in today if there's none, and taking the date off stops the repeat.
	// Add or Save sends it all in one add_todo or edit_todo.
	import Sheet from './Sheet.svelte';
	import {
		dayTitle,
		describeRepeat,
		everyOf,
		everyRepeat,
		everyUnits,
		everyWords,
		keptEvery,
		presets,
		quickPicks,
		repeatFor,
		weeklyDays,
		WEEKDAYS,
		withDays,
		type Every,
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
	// Every N: open while it's the repeat picked, with its number and unit kept as they're changed. It opens on 30 days.
	// svelte-ignore state_referenced_locally
	let every: Every = $state(everyOf(todo?.repeat ?? null) ?? { n: 30, unit: 'days' });
	// svelte-ignore state_referenced_locally
	let everyOpen = $state(everyOf(todo?.repeat ?? null) !== null);
	const everyOn = $derived(everyOpen && repeat !== null);

	// The date the repeats are worded from: the date picked, or today.
	const from = $derived(due ?? list.today);
	const choices = $derived.by(() => {
		const offered = presets(from);
		// A repeat set elsewhere that isn't one of these, such as every 2 weeks on two days, stays offered. Every N has
		// its own row.
		const weekly = weeklyDays(repeat);
		if (repeat && !weekly && !everyOf(repeat) && !offered.some((preset) => preset.repeat === repeat)) {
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
		everyOpen = false;
		repeat = chosen;
		if (chosen && !due) due = list.today;
	}

	function setEvery(next: Every) {
		every = keptEvery(
			next.unit === 'months' && !everyUnits(from).includes('months') ? { ...next, unit: 'days' } : next
		);
		if (!due) due = list.today;
		repeat = everyRepeat(every, due);
		everyOpen = true;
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
		if (!repeat) everyOpen = false;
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
				{@const on = !everyOn && (weekly ? weeklyDays(repeat) !== null : repeat === choice.repeat)}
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
			<div class="choice every" class:on={everyOn}>
				<button role="radio" aria-checked={everyOn} onclick={() => setEvery(every)}>
					<span class="dot" aria-hidden="true"></span>
					{everyOn && repeat ? describeRepeat(repeat, from) : 'Every … days, weeks or months'}
				</button>
				{#if everyOn}
					<div class="count">
						<button class="step" aria-label="Fewer" onclick={() => setEvery({ ...every, n: every.n - 1 })}>−</button>
						<input
							class="n"
							type="number"
							inputmode="numeric"
							aria-label="How many"
							value={every.n}
							onchange={(event) => setEvery({ ...every, n: event.currentTarget.valueAsNumber })}
						/>
						<button class="step" aria-label="More" onclick={() => setEvery({ ...every, n: every.n + 1 })}>+</button>
						<div class="units" role="group" aria-label="Unit">
							{#each everyUnits(from) as unit (unit)}
								<button aria-pressed={every.unit === unit} onclick={() => setEvery({ ...every, unit })}>{unit}</button>
							{/each}
						</div>
					</div>
					<div class="picks" role="group" aria-label="Quick picks">
						{#each quickPicks(from) as pick (everyWords(pick))}
							<button aria-pressed={repeat === everyRepeat(pick, from)} onclick={() => setEvery(pick)}>
								{everyWords(pick)}
							</button>
						{/each}
					</div>
				{/if}
			</div>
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

	/* Never squeezed: with Every N open, the sheet scrolls instead. */
	.button {
		flex: none;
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

	/* Every N (board AG): a number with − and +, the unit, and quick picks. */
	.count,
	.picks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		padding: 0 12px 10px 48px;
	}

	.step {
		width: 38px;
		height: 38px;
		border: none;
		border-radius: 19px;
		background: var(--card);
		color: var(--ink);
		font-size: 22px;
		font-weight: 700;
	}

	.n {
		width: 52px;
		height: 38px;
		box-sizing: border-box;
		border-radius: 10px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font-size: 18px;
		font-weight: 700;
		text-align: center;
		appearance: textfield;
	}

	.n::-webkit-inner-spin-button,
	.n::-webkit-outer-spin-button {
		appearance: none;
	}

	.units {
		display: flex;
		padding: 3px;
		border-radius: 19px;
		background: var(--card);
	}

	.units button,
	.picks button {
		height: 32px;
		padding: 0 11px;
		border: none;
		border-radius: 16px;
		background: none;
		color: var(--dim);
		font-size: 14px;
		font-weight: 700;
	}

	.picks button {
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
	}

	.units button[aria-pressed='true'],
	.picks button[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--on-ink);
	}

	.day[aria-pressed='true'] {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--on-ink);
	}
</style>
