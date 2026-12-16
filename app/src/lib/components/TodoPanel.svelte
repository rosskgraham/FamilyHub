<script lang="ts">
	import { sendChange } from '#lib/quick-action.ts';
	import {
		WEEKDAYS,
		weeklyDays,
		describeRepeat,
		everyOf,
		everyRepeat,
		everyUnits,
		everyWords,
		keptEvery,
		quickPicks,
		type Every,
		type Weekday
	} from '#lib/repeats.ts';
	import {
		changeFor,
		monthDays,
		monthOf,
		monthTitle,
		pickDate,
		pickEvery,
		pickRepeat,
		repeatChoices,
		shiftMonth,
		toggleDay,
		type PanelFields
	} from '#lib/todo-panel.ts';
	import type { Todo } from '#lib/todos.ts';
	import { addDays, formatDayMonth, formatWeekday, type DayKey } from '#lib/time.ts';

	let {
		todo = null,
		today,
		onclose
	}: {
		/** The To-do being edited, or null for a new one. */
		todo?: Todo | null;
		today: DayKey;
		onclose: () => void;
	} = $props();

	const MAX_TEXT = 200;

	// Each starts from the To-do's, then is the Household's to change.
	// svelte-ignore state_referenced_locally
	let fields: PanelFields = $state({ text: todo?.text ?? '', due: todo?.due ?? null, repeat: todo?.repeat ?? null });
	// svelte-ignore state_referenced_locally
	let month = $state(monthOf(todo?.due ?? null, today));
	// Every N days, weeks or months (AB#171, board I): its own row, open while it's the repeat picked, with its number and
	// unit kept as they're changed. It opens on 30 days.
	// svelte-ignore state_referenced_locally
	let every: Every = $state(everyOf(todo?.repeat ?? null) ?? { n: 30, unit: 'days' });
	// svelte-ignore state_referenced_locally
	let everyOpen = $state(everyOf(todo?.repeat ?? null) !== null);
	let sending = $state(false);
	let problem: string | null = $state(null);

	const tomorrow = $derived(addDays(today, 1));
	// The date the repeats are worded from: the date picked, or today.
	const from = $derived(fields.due ?? today);
	const choices = $derived(repeatChoices(from, fields.repeat));
	const days = $derived(weeklyDays(fields.repeat) ?? []);
	const everyOn = $derived(everyOpen && fields.repeat !== null);
	const longDay = (date: DayKey) => `${formatWeekday(date, 'long')} ${formatDayMonth(date)}`;

	const LETTERS: Record<Weekday, string> = { MO: 'M', TU: 'T', WE: 'W', TH: 'T', FR: 'F', SA: 'S', SU: 'S' };
	const NAMES: Record<Weekday, string> = {
		MO: 'Monday',
		TU: 'Tuesday',
		WE: 'Wednesday',
		TH: 'Thursday',
		FR: 'Friday',
		SA: 'Saturday',
		SU: 'Sunday'
	};

	function setDate(due: DayKey | null) {
		fields = pickDate(fields, due);
		if (due) month = monthOf(due, today);
	}

	function setRepeat(repeat: string | null) {
		everyOpen = false;
		fields = pickRepeat(fields, repeat, today);
		month = monthOf(fields.due, today);
	}

	function setEvery(next: Every) {
		every = keptEvery(
			next.unit === 'months' && !everyUnits(from).includes('months') ? { ...next, unit: 'days' } : next
		);
		everyOpen = true;
		fields = pickEvery(fields, every, today);
		month = monthOf(fields.due, today);
	}

	function tapDay(day: Weekday) {
		everyOpen = false;
		fields = toggleDay(fields, day, today);
		month = monthOf(fields.due, today);
	}

	// Add sends one add_todo; Save one edit_todo with only what changed, or nothing if nothing did.
	async function save(event?: SubmitEvent) {
		event?.preventDefault();
		if (!fields.text.trim() || sending) return;
		const change = changeFor(todo, fields);
		if (!change) return onclose();
		sending = true;
		problem = await sendChange('/api/todos', change);
		sending = false;
		if (!problem) onclose();
	}

	function focus(node: HTMLInputElement, on: boolean) {
		if (on) node.focus();
	}
</script>

<!-- The panel + Add to-do and Edit open (board H): the text, Date and Repeat, with Cancel and Save (Add for a new one) at
     the top. The text box has its own form, so the on-screen keyboard lifts only that, if anything, never the panel's
     top; its Enter saves. Cancel, or a tap outside, sends nothing. -->
<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
	<div class="panel" role="dialog" aria-modal="true" aria-labelledby="todo-panel-title">
		<div class="top">
			<h2 id="todo-panel-title">{todo ? 'Edit to-do' : 'New to-do'}</h2>
			<div class="buttons">
				<button class="quiet" onclick={onclose}>Cancel</button>
				<button class="primary" disabled={!fields.text.trim() || sending} onclick={() => save()}
					>{todo ? 'Save' : 'Add'}</button
				>
			</div>
		</div>

		{#if problem}<p class="message" role="alert">{problem}</p>{/if}

		<form class="text" onsubmit={save}>
			<label for="todo-text">To-do · tap to type</label>
			<input
				id="todo-text"
				bind:value={fields.text}
				maxlength={MAX_TEXT}
				placeholder="What needs doing?"
				aria-label={todo ? 'To-do' : 'New to-do'}
				autocomplete="off"
				use:focus={!todo}
			/>
			<!-- What the Hub's keyboard calls its Enter key. -->
			<button type="submit" hidden>{todo ? 'Save' : 'Add'}</button>
		</form>

		<div class="fields">
			<section class="date" aria-label="Date">
				<p class="label">Date</p>
				<div class="quick">
					<button class="chip none" aria-pressed={fields.due === null} onclick={() => setDate(null)}>No date</button>
					<button class="chip" aria-pressed={fields.due === today} onclick={() => setDate(today)}>Today</button>
					<button class="chip" aria-pressed={fields.due === tomorrow} onclick={() => setDate(tomorrow)}>Tomorrow</button
					>
				</div>
				<div class="month">
					<button class="round" aria-label="Previous month" onclick={() => (month = shiftMonth(month, -1))}>‹</button>
					<span class="month-title">{monthTitle(month)}</span>
					<button class="round" aria-label="Next month" onclick={() => (month = shiftMonth(month, 1))}>›</button>
				</div>
				<div class="grid">
					{#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as name (name)}
						<span class="weekday">{name}</span>
					{/each}
					{#each monthDays(month) as { date, inMonth } (date)}
						<button
							class="day"
							class:out={!inMonth}
							class:today={date === today}
							aria-label={longDay(date)}
							aria-pressed={fields.due === date}
							onclick={() => setDate(date)}>{Number(date.slice(8))}</button
						>
					{/each}
				</div>
			</section>

			<section class="repeat" aria-label="Repeat">
				<p class="label">Repeat · worded from {longDay(from)}</p>
				<div class="choices" role="radiogroup" aria-label="Repeat">
					{#each choices as choice (choice.label)}
						{@const weekly = weeklyDays(choice.repeat) !== null}
						{@const on = !everyOn && (weekly ? days.length > 0 : fields.repeat === choice.repeat)}
						<div class="choice" class:on>
							<button
								class="pick"
								role="radio"
								aria-checked={on}
								onclick={() => setRepeat(weekly && on ? fields.repeat : choice.repeat)}
							>
								<span class="dot" aria-hidden="true"></span>
								{weekly && on && fields.repeat ? describeRepeat(fields.repeat, from) : choice.label}
							</button>
							{#if weekly}
								<div class="days" role="group" aria-label="Days of the week">
									{#each WEEKDAYS as day (day)}
										<button
											class="weekly-day"
											aria-label={NAMES[day]}
											aria-pressed={on && days.includes(day)}
											onclick={() => tapDay(day)}>{LETTERS[day]}</button
										>
									{/each}
								</div>
							{/if}
						</div>
					{/each}
					<div class="choice every" class:on={everyOn}>
						<div class="every-head">
							<button class="pick" role="radio" aria-checked={everyOn} onclick={() => setEvery(every)}>
								<span class="dot" aria-hidden="true"></span>
								{everyOn && fields.repeat ? describeRepeat(fields.repeat, from) : 'Every … days, weeks or months'}
							</button>
							{#if everyOn}
								<div class="count" role="group" aria-label="How many">
									<button class="step" aria-label="Fewer" onclick={() => setEvery({ ...every, n: every.n - 1 })}
										>−</button
									>
									<span class="n">{every.n}</span>
									<button class="step" aria-label="More" onclick={() => setEvery({ ...every, n: every.n + 1 })}
										>+</button
									>
								</div>
								<div class="units" role="group" aria-label="Unit">
									{#each everyUnits(from) as unit (unit)}
										<button aria-pressed={every.unit === unit} onclick={() => setEvery({ ...every, unit })}
											>{unit}</button
										>
									{/each}
								</div>
							{/if}
						</div>
						{#if everyOn}
							<div class="picks" role="group" aria-label="Quick picks">
								<span>Quick:</span>
								{#each quickPicks(from) as pick (everyWords(pick))}
									<button aria-pressed={fields.repeat === everyRepeat(pick, from)} onclick={() => setEvery(pick)}
										>{everyWords(pick)}</button
									>
								{/each}
							</div>
						{/if}
					</div>
				</div>
			</section>
		</div>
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
		gap: 24px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	.top {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
	}
	h2 {
		margin: 0;
		font-size: 44px;
		font-weight: 700;
	}
	.buttons {
		display: flex;
		gap: 14px;
	}
	.primary,
	.quiet {
		height: 72px;
		padding: 0 32px;
		box-sizing: border-box;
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
	.text {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	label,
	.label {
		margin: 0;
		font-size: 22px;
		font-weight: 600;
		color: var(--dim);
	}
	input {
		height: 76px;
		box-sizing: border-box;
		padding: 0 24px;
		border-radius: 16px;
		border: 2px solid var(--line);
		background: var(--soft);
		color: var(--ink);
		font: inherit;
		font-size: 34px;
		font-weight: 600;
	}
	input:focus {
		border-color: var(--ink);
		background: var(--card);
		outline: none;
	}
	.fields {
		flex: 1;
		min-height: 0;
		display: flex;
		gap: 36px;
	}
	.date {
		width: 760px;
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.quick {
		display: flex;
		gap: 12px;
	}
	.chip {
		height: 60px;
		padding: 0 24px;
		box-sizing: border-box;
		border-radius: 30px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font-size: 24px;
		font-weight: 700;
	}
	.chip.none {
		border-style: dashed;
	}
	.chip[aria-pressed='true'] {
		border: 2px solid var(--ink);
		background: var(--ink);
		color: var(--on-ink);
	}
	.month {
		margin-top: 4px;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.round {
		width: 60px;
		height: 60px;
		border: 0;
		border-radius: 30px;
		background: var(--soft);
		color: var(--ink);
		font-size: 30px;
	}
	.month-title {
		font-size: 30px;
		font-weight: 700;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		grid-template-rows: 36px;
		grid-auto-rows: 64px;
		gap: 6px;
	}
	.weekday {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 20px;
		font-weight: 700;
		color: var(--dim);
	}
	.day {
		border: 0;
		border-radius: 16px;
		background: var(--soft);
		color: var(--ink);
		font-size: 26px;
		font-weight: 500;
	}
	.day.out {
		color: var(--dim);
		opacity: 0.6;
	}
	.day.today {
		box-shadow: inset 0 0 0 2px var(--line);
	}
	.day[aria-pressed='true'] {
		background: var(--ink);
		color: var(--on-ink);
		font-weight: 700;
		opacity: 1;
	}
	.repeat {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.choices {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.choice {
		flex: 1;
		min-height: 0;
		max-height: 84px;
		box-sizing: border-box;
		padding: 0 24px 0 0;
		border-radius: 18px;
		border: 3px solid transparent;
		background: var(--soft);
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.choice.on {
		border-color: var(--ink);
		background: var(--card);
	}
	.pick {
		flex: 1;
		min-width: 0;
		align-self: stretch;
		padding: 0 0 0 24px;
		border: 0;
		background: none;
		color: var(--ink);
		font-size: 28px;
		font-weight: 600;
		text-align: left;
		display: flex;
		align-items: center;
		gap: 20px;
		white-space: nowrap;
		overflow: hidden;
	}
	.on .pick {
		font-weight: 700;
	}
	.dot {
		width: 32px;
		height: 32px;
		flex: none;
		box-sizing: border-box;
		border-radius: 50%;
		border: 2px solid var(--box);
		background: var(--card);
	}
	.on .dot {
		border: 9px solid var(--ink);
	}
	.days {
		display: flex;
		gap: 6px;
	}
	.weekly-day {
		width: 44px;
		height: 44px;
		box-sizing: border-box;
		border-radius: 22px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--dim);
		font-size: 20px;
		font-weight: 700;
	}
	/* Every N days, weeks or months (board I): open, it takes the room it needs, and the presets share the rest. */
	.choice.every {
		flex: none;
		max-height: none;
		min-height: 72px;
		flex-direction: column;
		align-items: stretch;
		justify-content: center;
		gap: 12px;
	}
	.choice.every.on {
		padding: 14px 24px 14px 0;
	}
	.every-head {
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.every-head .pick {
		min-height: 66px;
	}
	.count {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.step {
		width: 60px;
		height: 60px;
		border: 0;
		border-radius: 30px;
		background: var(--soft);
		color: var(--ink);
		font-size: 34px;
		font-weight: 700;
	}
	.n {
		min-width: 76px;
		text-align: center;
		font-size: 34px;
		font-weight: 700;
	}
	.units {
		display: flex;
		padding: 4px;
		border-radius: 30px;
		background: var(--soft);
	}
	.units button {
		height: 52px;
		padding: 0 22px;
		border: 0;
		border-radius: 26px;
		background: none;
		color: var(--dim);
		font-size: 22px;
		font-weight: 700;
	}
	.units button[aria-pressed='true'],
	.picks button[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--on-ink);
	}
	.picks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		padding-left: 76px;
	}
	.picks span {
		font-size: 20px;
		font-weight: 600;
		color: var(--dim);
	}
	.picks button {
		height: 48px;
		padding: 0 20px;
		border-radius: 24px;
		border: 2px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font-size: 22px;
		font-weight: 700;
	}
	.weekly-day[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--on-ink);
	}
</style>
