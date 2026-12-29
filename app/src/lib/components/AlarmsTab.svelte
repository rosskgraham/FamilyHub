<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { clock } from '#lib/clock.svelte.ts';
	import { clockFormat, showTime } from '#lib/show-time.svelte.ts';
	import {
		DAY_LETTERS,
		MAX_ALARMS,
		NAME_CHIPS,
		alarmLabel,
		describeDays,
		describeNext,
		hourShown,
		stepHour,
		stepMinute,
		type Alarm
	} from '#lib/alarms.ts';
	import { dayKey, formatTime, ukTime } from '#lib/time.ts';

	// The Alarms tab of the Timers panel (mockup F in design/mockups/timers/): a time set by hour and by minute (mockup in design/mockups/alarm-time/), the days it
	// repeats on (none means once), a name, and the alarms already set, each with a switch. Tapping one, or its pencil, edits it. The
	// alarms are the Hub's server's (AB#153); each change asks it, then loads again.

	let { alarms, name = $bindable(), ontype }: { alarms: Alarm[]; name: string | null; ontype: () => void } = $props();

	const full = $derived(alarms.length >= MAX_ALARMS);
	const typed = $derived(name !== null && !NAME_CHIPS.includes(name));

	/** The next 5-minute mark after now, as UK time. */
	function nextMark(): string {
		const [h, m] = formatTime(clock.now).split(':').map(Number) as [number, number];
		const total = (h * 60 + m + 5 - (m % 5)) % 1440;
		return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
	}

	let time = $state(nextMark());
	let days = $state<number[]>([]);
	let editing = $state<Alarm | null>(null);
	let problem = $state<string | null>(null);

	const hour = $derived(hourShown(time, clockFormat()));

	const shown = (hhmm: string) => showTime(ukTime(dayKey(clock.now), hhmm));

	async function ask(url: string, method: string, body?: unknown): Promise<boolean> {
		problem = null;
		try {
			const response = await fetch(url, {
				method,
				...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
			});
			await invalidateAll();
			if (!response.ok && response.status !== 404) {
				problem = response.status === 409 ? `${MAX_ALARMS} alarms is the most` : 'That didn’t work. Try again.';
			}
			return response.ok;
		} catch {
			problem = 'That didn’t work. Try again.';
			return false;
		}
	}

	function reset() {
		editing = null;
		time = nextMark();
		days = [];
		name = null;
	}

	function edit(alarm: Alarm) {
		editing = alarm;
		time = alarm.time;
		days = [...alarm.days];
		name = alarm.name;
	}

	// Holding a stepper button repeats, after a moment, like the keyboard's backspace: the first step on press, then
	// every 120 ms from 450 ms. A key press (which has no pointer) steps once through click.
	let repeat: ReturnType<typeof setTimeout> | undefined;
	function stopRepeat() {
		clearTimeout(repeat);
		clearInterval(repeat);
		repeat = undefined;
	}
	function hold(step: (time: string, direction: 1 | -1) => string, direction: 1 | -1) {
		const go = () => (time = step(time, direction));
		return {
			onpointerdown: () => {
				go();
				stopRepeat();
				repeat = setTimeout(() => (repeat = setInterval(go, 120)), 450);
			},
			onpointerup: stopRepeat,
			onpointerleave: stopRepeat,
			onpointercancel: stopRepeat,
			onclick: (e: MouseEvent) => e.detail === 0 && go()
		};
	}

	function toggleDay(day: number) {
		days = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
	}

	async function save() {
		const body = { time, days, name };
		const ok = editing ? await ask(`/api/alarms/${editing.id}`, 'PATCH', body) : await ask('/api/alarms', 'POST', body);
		if (ok) reset();
	}

	async function remove() {
		if (editing && (await ask(`/api/alarms/${editing.id}`, 'DELETE'))) reset();
	}
</script>

<div class="columns">
	<div class="new">
		<h3>{editing ? 'Change alarm' : 'New alarm'}</h3>
		<div class="own">
			<div class="part">
				<button class="step" aria-label="Earlier hour" {...hold(stepHour, -1)}>−</button>
				<div class="num">
					<b class="tabular" aria-live="polite" data-testid="alarm-hour">{hour.text}</b>
					<small>{hour.label}</small>
				</div>
				<button class="step" aria-label="Later hour" {...hold(stepHour, 1)}>+</button>
			</div>
			<div class="colon" aria-hidden="true">:</div>
			<div class="part">
				<button class="step" aria-label="Earlier minute" {...hold(stepMinute, -1)}>−</button>
				<div class="num">
					<b class="tabular" aria-live="polite" data-testid="alarm-minute">{time.slice(3)}</b>
					<small>min</small>
				</div>
				<button class="step" aria-label="Later minute" {...hold(stepMinute, 1)}>+</button>
			</div>
		</div>
		<div class="label">
			Days <span class="hint-inline">{days.length === 0 ? 'none chosen: once' : describeDays(days)}</span>
		</div>
		<div class="days" role="group" aria-label="Days">
			{#each DAY_LETTERS as letter, day (day)}
				<button
					class="day"
					class:on={days.includes(day)}
					aria-pressed={days.includes(day)}
					aria-label={describeDays([day]).slice(0, -1)}
					onclick={() => toggleDay(day)}>{letter}</button
				>
			{/each}
		</div>
		<div class="label">Name</div>
		<div class="chips" role="group" aria-label="Name">
			<button class="chip" class:on={name === null} aria-pressed={name === null} onclick={() => (name = null)}
				>No name</button
			>
			{#each NAME_CHIPS as chip (chip)}
				<button class="chip" class:on={name === chip} aria-pressed={name === chip} onclick={() => (name = chip)}
					>{chip}</button
				>
			{/each}
			<button class="chip" class:on={typed} aria-pressed={typed} onclick={ontype}>{typed ? name : 'Type…'}</button>
		</div>
		<div class="acts">
			<button class="save" disabled={full && !editing} onclick={save}>{editing ? 'Save changes' : 'Save alarm'}</button>
			{#if editing}
				<button class="small-button" onclick={reset}>Cancel</button>
				<button class="small-button" onclick={remove}>
					<svg
						width="28"
						height="28"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg
					>
					Delete
				</button>
			{/if}
		</div>
	</div>

	<div class="list">
		<h3>Alarms</h3>
		{#each alarms as alarm (alarm.id)}
			<div class="row" class:off={!alarm.enabled} class:editing={editing?.id === alarm.id} data-testid="alarm">
				<!-- The whole row opens the alarm too; the pencil is its button for the keyboard and screen readers. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="info" onclick={() => edit(alarm)}>
					<span class="time tabular">{shown(alarm.time)}</span>
					<span class="what">
						<span class="name">{alarmLabel(alarm)}</span>
						<span class="sub"
							>{describeDays(alarm.days)}{alarm.enabled ? ` · next ${describeNext(alarm, clock.now)}` : ' · off'}</span
						>
					</span>
				</div>
				<button
					class="pencil"
					aria-label="Change {alarmLabel(alarm)} at {shown(alarm.time)}"
					onclick={() => edit(alarm)}
				>
					<svg
						width="34"
						height="34"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg
					>
				</button>
				<button
					class="switch"
					class:on={alarm.enabled}
					role="switch"
					aria-checked={alarm.enabled}
					aria-label="{alarmLabel(alarm)} at {shown(alarm.time)}"
					onclick={() => ask(`/api/alarms/${alarm.id}`, 'PATCH', { enabled: !alarm.enabled })}
				>
					<span class="knob"></span>
				</button>
			</div>
		{:else}
			<div class="none">No alarms set</div>
		{/each}
		{#if alarms.length > 0}
			<div class="hint">Tap an alarm to change or delete it</div>
		{/if}
	</div>
</div>

{#if full}
	<div class="limit" role="status">{MAX_ALARMS} alarms is the most. Delete one to add another.</div>
{/if}
{#if problem}
	<div class="limit" role="alert">{problem}</div>
{/if}
<div class="foot">
	An alarm fills the screen and chimes like a finished timer. In Lights out the screen lights a minute before.
</div>

<style>
	.columns {
		display: grid;
		grid-template-columns: 680px minmax(0, 1fr);
		gap: 40px;
		align-items: start;
	}
	h3 {
		margin: 0 0 16px;
		font-size: 30px;
		font-weight: 700;
	}
	button {
		font-family: inherit;
	}
	button:disabled {
		color: var(--line);
		border-color: var(--line);
	}
	.own {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 130px;
		box-sizing: border-box;
		background: var(--soft);
		border-radius: 28px;
		padding: 0 20px;
	}
	.part {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.step {
		width: 88px;
		height: 88px;
		box-sizing: border-box;
		border-radius: 24px;
		border: 3px solid var(--ink);
		background: var(--card);
		color: var(--ink);
		font-size: 48px;
		font-weight: 700;
		line-height: 1;
		touch-action: manipulation;
		user-select: none;
	}
	.num {
		width: 104px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
	}
	.num b {
		font-size: 72px;
		font-weight: 700;
		line-height: 1;
	}
	.num small {
		font-size: 20px;
		color: var(--dim);
		font-weight: 600;
		margin-top: 4px;
	}
	.colon {
		font-size: 72px;
		font-weight: 700;
		line-height: 1;
		margin-top: -24px;
	}
	.label {
		font-size: 24px;
		color: var(--dim);
		margin: 20px 0 10px;
	}
	.hint-inline {
		margin-left: 12px;
		font-weight: 600;
	}
	.days {
		display: flex;
		gap: 10px;
	}
	.day {
		width: 78px;
		height: 68px;
		border: 2px solid var(--line);
		border-radius: 20px;
		background: var(--card);
		color: var(--ink);
		font-size: 28px;
		font-weight: 700;
	}
	.day.on {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--card);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}
	.chip {
		height: 64px;
		padding: 0 24px;
		border: 2px solid var(--line);
		border-radius: 20px;
		background: var(--card);
		color: var(--ink);
		font-size: 26px;
		font-weight: 600;
		max-width: 260px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chip.on {
		border-color: var(--ink);
		background: var(--soft);
	}
	.acts {
		display: flex;
		gap: 14px;
		align-items: center;
		margin-top: 24px;
	}
	.save {
		height: 96px;
		padding: 0 40px;
		border: 3px solid var(--ink);
		border-radius: 26px;
		background: var(--ink);
		color: var(--card);
		font-size: 36px;
		font-weight: 700;
	}
	.save:disabled {
		background: none;
	}
	.small-button {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		height: 72px;
		padding: 0 26px;
		border: 2px solid var(--ink);
		border-radius: 22px;
		background: var(--card);
		color: var(--ink);
		font-size: 28px;
		font-weight: 700;
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.list h3 {
		margin-bottom: 2px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 20px;
		background: var(--soft);
		border-radius: 28px;
		padding: 14px 24px;
		border: 3px solid transparent;
	}
	.row.editing {
		border-color: var(--ink);
	}
	.pencil {
		flex: none;
		width: 72px;
		height: 72px;
		box-sizing: border-box;
		padding: 0;
		border: 3px solid var(--ink);
		border-radius: 22px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.hint {
		font-size: 24px;
		font-weight: 600;
		color: var(--dim);
	}
	.row.off .info {
		opacity: 0.55;
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 20px;
	}
	.time {
		font-size: 56px;
		font-weight: 700;
		line-height: 1;
		min-width: 190px;
	}
	.what {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.name {
		font-size: 30px;
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub {
		font-size: 22px;
		color: var(--dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.switch {
		width: 96px;
		height: 56px;
		border-radius: 28px;
		border: 3px solid var(--ink);
		background: var(--card);
		padding: 0;
		position: relative;
		flex: none;
	}
	.switch .knob {
		position: absolute;
		top: 5px;
		left: 6px;
		width: 38px;
		height: 38px;
		border-radius: 50%;
		background: var(--ink);
	}
	.switch.on {
		background: var(--ink);
	}
	.switch.on .knob {
		left: 44px;
		background: var(--card);
	}
	.none {
		font-size: 28px;
		color: var(--dim);
	}
	.limit {
		font-size: 26px;
		font-weight: 700;
		color: var(--problem);
	}
	.foot {
		font-size: 24px;
		color: var(--dim);
	}
</style>
