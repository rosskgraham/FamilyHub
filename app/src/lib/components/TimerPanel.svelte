<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { clock } from '#lib/clock.svelte.ts';
	import { showTime } from '#lib/show-time.svelte.ts';
	import AlarmsTab from './AlarmsTab.svelte';
	import { MAX_NAME as MAX_ALARM_NAME, type Alarm } from '#lib/alarms.ts';
	import { timerPanel } from '#lib/timer-panel.svelte.ts';
	import {
		MAX_HOURS,
		MAX_NAME,
		MAX_TIMERS,
		NAME_CHIPS,
		PRESETS,
		formatLeft,
		formatLength,
		lengthMinutes,
		stepHours,
		soonestFirst,
		stepMinutes,
		timeLeft,
		timerLabel,
		type Timer
	} from '#lib/timers.ts';

	// The Timers panel (mockups C and H in design/mockups/timers/), opened by the Timer button in the header. It looks and
	// closes like the Heating panel. The timers are the Hub's server's (AB#151); each change asks it, then loads again.

	let { timers, alarms = [] }: { timers: Timer[]; alarms?: Alarm[] } = $props();

	// Two tabs (AB#153): Timers, and Alarms at a time of day. Naming one, with the keyboard, is the same small card.
	let tab = $state<'timers' | 'alarms'>('timers');
	let alarmName = $state<string | null>(null);
	let namingAlarm = $state(false);

	const running = $derived(soonestFirst(timers));
	const full = $derived(timers.length >= MAX_TIMERS);

	// The custom length (AB#211): hours and minutes, each with its own − and +. It opens at 0 h 10 min.
	let length = $state({ hours: 0, minutes: 10 });
	const total = $derived(lengthMinutes(length));
	const atMax = $derived(length.hours >= MAX_HOURS);
	// The name for the next timer: none, a chip's, or one typed.
	let name = $state<string | null>(null);
	let naming = $state(false);
	let problem = $state<string | null>(null);

	const typed = $derived(name !== null && !NAME_CHIPS.includes(name));

	async function ask(url: string, method: string, body?: unknown): Promise<boolean> {
		problem = null;
		try {
			const response = await fetch(url, {
				method,
				...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
			});
			await invalidateAll();
			if (!response.ok && response.status !== 404) {
				problem = response.status === 409 ? `${MAX_TIMERS} timers is the most` : 'That didn’t work. Try again.';
			}
			return response.ok;
		} catch {
			problem = 'That didn’t work. Try again.';
			return false;
		}
	}

	async function start(minutes: number) {
		if (full) return;
		if (await ask('/api/timers', 'POST', { minutes, name })) name = null;
	}

	let close: HTMLButtonElement | undefined = $state();
	$effect(() => close?.focus());
	const focus = (node: HTMLInputElement) => node.focus();
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && timerPanel.close()} />

<!-- Tapping anywhere outside the card closes it, as does Close. -->
<div
	class="backdrop"
	class:naming={naming || namingAlarm}
	role="presentation"
	onclick={(e) => e.target === e.currentTarget && timerPanel.close()}
>
	<div class="card" class:small={naming || namingAlarm} role="dialog" aria-modal="true" aria-labelledby="timers-title">
		{#if namingAlarm}
			<div class="top">
				<h2 id="timers-title">Name the alarm</h2>
			</div>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					alarmName = alarmName?.trim() || null;
					namingAlarm = false;
				}}
			>
				<input
					aria-label="Alarm name"
					bind:value={() => alarmName ?? '', (v) => (alarmName = v)}
					maxlength={MAX_ALARM_NAME}
					autocomplete="off"
					use:focus
				/>
				<button type="submit" class="go">Done</button>
			</form>
		{:else if naming}
			<div class="top">
				<h2 id="timers-title">Name the timer</h2>
			</div>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					name = name?.trim() || null;
					naming = false;
				}}
			>
				<input
					aria-label="Timer name"
					bind:value={() => name ?? '', (v) => (name = v)}
					maxlength={MAX_NAME}
					autocomplete="off"
					use:focus
				/>
				<button type="submit" class="go">Done</button>
			</form>
		{:else}
			<div class="top">
				<h2 id="timers-title">{tab === 'alarms' ? 'Alarms' : 'Timers'}</h2>
				<div class="tabs" role="tablist" aria-label="Timers or alarms">
					<button
						role="tab"
						aria-selected={tab === 'timers'}
						class:on={tab === 'timers'}
						onclick={() => (tab = 'timers')}>Timers</button
					>
					<button
						role="tab"
						aria-selected={tab === 'alarms'}
						class:on={tab === 'alarms'}
						onclick={() => (tab = 'alarms')}>Alarms</button
					>
				</div>
				<button class="close" bind:this={close} onclick={() => timerPanel.close()}>Close</button>
			</div>

			{#if tab === 'alarms'}
				<AlarmsTab {alarms} bind:name={alarmName} ontype={() => (namingAlarm = true)} />
			{:else}
				<div class="columns">
					<div class="start">
						<h3>Start a timer</h3>
						<div class="presets">
							{#each PRESETS as preset (preset)}
								<button class="preset" disabled={full} onclick={() => start(preset)}>
									<span class="n">{preset}</span><span class="u">min</span>
								</button>
							{/each}
						</div>
						<div class="own-label">Or set your own</div>
						<div class="own">
							<div class="part">
								<button
									class="step"
									aria-label="Fewer hours"
									disabled={length.hours <= 0}
									onclick={() => (length = stepHours(length, -1))}>−</button
								>
								<div class="length tabular" data-testid="timer-hours" aria-live="polite">
									{length.hours}<small>h</small>
								</div>
								<button
									class="step"
									aria-label="More hours"
									disabled={atMax}
									onclick={() => (length = stepHours(length, 1))}>+</button
								>
							</div>
							<div class="part">
								<button
									class="step"
									aria-label="Fewer minutes"
									disabled={length.minutes <= 0}
									onclick={() => (length = stepMinutes(length, -1))}>−</button
								>
								<div class="length tabular" data-testid="timer-minutes" aria-live="polite">
									{length.minutes}<small>min</small>
								</div>
								<button
									class="step"
									aria-label="More minutes"
									disabled={atMax || length.minutes >= 55}
									onclick={() => (length = stepMinutes(length, 1))}>+</button
								>
							</div>
						</div>
						<div class="chips" role="group" aria-label="Name">
							<button class="chip" class:on={name === null} aria-pressed={name === null} onclick={() => (name = null)}
								>No name</button
							>
							{#each NAME_CHIPS as chip (chip)}
								<button class="chip" class:on={name === chip} aria-pressed={name === chip} onclick={() => (name = chip)}
									>{chip}</button
								>
							{/each}
							<button class="chip" class:on={typed} aria-pressed={typed} onclick={() => (naming = true)}>
								{typed ? name : 'Type…'}
							</button>
						</div>
						<div class="start-row">
							<button class="start-button" disabled={full || total < 1} onclick={() => start(total)}>Start</button>
						</div>
					</div>

					<div class="running">
						<h3>Running</h3>
						{#each running as timer (timer.id)}
							{@const left = timeLeft(timer, clock.now)}
							<div class="row" data-testid="running-timer">
								<div class="time tabular" class:done={left === 0} class:hours={left >= 3600}>
									{left === 0 ? 'Done' : formatLeft(left)}
								</div>
								<div class="what">
									<div class="name">{timerLabel(timer)}</div>
									<div class="sub">{formatLength(timer.minutes)} · done at {showTime(new Date(timer.endsAt))}</div>
								</div>
								<button
									class="small-button"
									aria-label="Add a minute to {timerLabel(timer)}"
									onclick={() => ask(`/api/timers/${timer.id}/minute`, 'POST')}>+1 min</button
								>
								<button
									class="small-button"
									aria-label="Stop {timerLabel(timer)}"
									onclick={() => ask(`/api/timers/${timer.id}`, 'DELETE')}>Stop</button
								>
							</div>
						{:else}
							<div class="none">Nothing running</div>
						{/each}
					</div>
				</div>

				{#if full}
					<div class="limit" role="status">{MAX_TIMERS} timers is the most. Stop one to start another.</div>
				{/if}
				{#if problem}
					<div class="limit" role="alert">{problem}</div>
				{/if}
				<div class="foot">
					A finished timer shows Done until someone taps Stop. Set on the Hub only: the Kitchen Echo’s timers don’t show
					here.
				</div>
			{/if}
		{/if}
	</div>
</div>

<style>
	.backdrop {
		position: absolute;
		inset: 0;
		z-index: 5;
		background: rgb(0 0 0 / 0.45);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	/* The keyboard takes the bottom of the screen while a name is typed. */
	.backdrop.naming {
		align-items: flex-start;
		padding-top: 96px;
	}
	.card {
		width: 1500px;
		box-sizing: border-box;
		padding: 40px 48px 40px;
		border: 4px solid var(--ink);
		border-radius: 36px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 24px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
	}
	.card.small {
		width: 1000px;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		margin: 0;
		font-size: 60px;
		font-weight: 700;
	}
	h3 {
		margin: 0 0 16px;
		font-size: 30px;
		font-weight: 700;
	}
	.tabs {
		display: flex;
		gap: 6px;
		padding: 6px;
		border-radius: 24px;
		background: var(--soft);
		margin-right: auto;
		margin-left: 40px;
	}
	.tabs button {
		height: 60px;
		padding: 0 30px;
		border: 0;
		border-radius: 18px;
		background: none;
		color: var(--dim);
		font-size: 28px;
		font-weight: 700;
	}
	.tabs button.on {
		background: var(--card);
		color: var(--ink);
	}
	.close {
		height: 72px;
		padding: 0 32px;
		border: 2px solid currentColor;
		border-radius: 22px;
		background: none;
		color: inherit;
		font-size: 26px;
		font-weight: 700;
	}
	.columns {
		display: grid;
		grid-template-columns: 680px 1fr;
		gap: 40px;
		align-items: start;
	}
	.presets {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 14px;
	}
	button {
		font-family: inherit;
	}
	.preset {
		height: 104px;
		border: 3px solid var(--ink);
		border-radius: 24px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
	}
	.preset .n {
		font-size: 40px;
		font-weight: 700;
		line-height: 1;
	}
	.preset .u {
		font-size: 22px;
		color: var(--dim);
	}
	button:disabled {
		color: var(--line);
		border-color: var(--line);
	}
	button:disabled * {
		color: var(--line);
	}
	.own-label {
		font-size: 24px;
		color: var(--dim);
		margin: 20px 0 10px;
	}
	.own {
		display: flex;
		align-items: center;
		justify-content: space-between;
		background: var(--soft);
		border-radius: 28px;
		padding: 16px 20px;
	}
	.part {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.start-row {
		display: flex;
		justify-content: flex-end;
		margin-top: 20px;
	}
	.step {
		width: 84px;
		height: 84px;
		border-radius: 26px;
		border: 3px solid var(--ink);
		background: var(--card);
		color: var(--ink);
		font-size: 52px;
		font-weight: 700;
		line-height: 1;
	}
	.length {
		min-width: 110px;
		text-align: center;
		font-size: 60px;
		font-weight: 700;
	}
	.length small {
		font-size: 26px;
		font-weight: 600;
		color: var(--dim);
		margin-left: 6px;
	}
	.start-button,
	.go {
		height: 96px;
		padding: 0 40px;
		border: 3px solid var(--ink);
		border-radius: 26px;
		background: var(--ink);
		color: var(--card);
		font-size: 36px;
		font-weight: 700;
	}
	.start-button:disabled {
		background: none;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 20px;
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
	.running {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.running h3 {
		margin-bottom: 2px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 20px;
		background: var(--soft);
		border-radius: 28px;
		padding: 18px 24px;
	}
	.time {
		font-size: 64px;
		font-weight: 700;
		line-height: 1;
		min-width: 190px;
	}
	/* A countdown with hours is wider, so it's drawn smaller to leave the name room beside +1 min and Stop. */
	.time.hours {
		font-size: 50px;
	}
	.time.done {
		color: var(--problem);
	}
	.what {
		flex: 1;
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
	}
	.small-button {
		height: 72px;
		padding: 0 26px;
		border: 2px solid var(--ink);
		border-radius: 22px;
		background: var(--card);
		color: var(--ink);
		font-size: 28px;
		font-weight: 700;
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
	form {
		display: flex;
		gap: 20px;
	}
	input {
		flex: 1;
		min-width: 0;
		height: 96px;
		box-sizing: border-box;
		padding: 0 28px;
		border: 3px solid var(--ink);
		border-radius: 26px;
		background: var(--card);
		color: var(--ink);
		font-family: inherit;
		font-size: 44px;
	}
</style>
