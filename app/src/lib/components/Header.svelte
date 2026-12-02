<script lang="ts">
	import { clock } from '#lib/clock.svelte.ts';
	import FlameIcon from './FlameIcon.svelte';
	import BellIcon from './BellIcon.svelte';
	import TimerIcon from './TimerIcon.svelte';
	import TreeIcon from './TreeIcon.svelte';
	import { headerCountdown, countdownName } from '#lib/christmas.ts';
	import WeatherIcon from './WeatherIcon.svelte';
	import { formatDegrees, heatingSummary, type Heating } from '#lib/heating.ts';
	import { RAIN_HOURS, type Weather } from '#lib/weather.ts';
	import { dayKey, formatDayMonth, formatWeekday } from '#lib/time.ts';
	import { showTime } from '#lib/show-time.svelte.ts';
	import { heatingPanel } from '#lib/heating-panel.svelte.ts';
	import { weatherPanel } from '#lib/weather-panel.svelte.ts';
	import { timerPanel } from '#lib/timer-panel.svelte.ts';
	import { headerTimer, type Timer } from '#lib/timers.ts';

	let { weather, heating, timers }: { weather: Weather | null; heating: Heating | null; timers: Timer[] } = $props();

	const today = $derived(dayKey(clock.now));
	// The soonest timer, counting down from its end time with the clock.
	const timer = $derived(headerTimer(timers, clock.now));
	// The countdown to Christmas, in December. It steps aside while a timer runs or rings.
	const countdown = $derived(headerCountdown(today, timer));
</script>

<header>
	<div class="when">
		<div class="clock tabular">{showTime(clock.now)}</div>
		<div>
			<div class="weekday">{formatWeekday(today, 'long')}</div>
			<div class="date">{formatDayMonth(today)}</div>
		</div>
	</div>

	<!-- The Timer button, or while timers run, the soonest counting down (mockups A and B in design/mockups/timers/).
		Either opens the Timers panel. -->
	<button
		class="timer"
		class:running={timer}
		class:done={timer?.done}
		aria-haspopup="dialog"
		aria-label={timer ? `Timers, ${timers.length} running` : 'Timer'}
		onclick={() => timerPanel.show()}
	>
		{#if timer?.done}<BellIcon size={40} />{:else}<TimerIcon size={timer ? 40 : 48} />{/if}
		{#if timer}
			<span class="left tabular">{timer.left}</span>
			<span class="about">
				<span class="name">{timer.name}</span>
				{#if timer.more > 0}<span class="more">+{timer.more} more</span>{/if}
			</span>
		{:else}
			<span class="label">Timer</span>
		{/if}
	</button>

	{#if countdown}
		<!-- Counts the days to Christmas (AB#156, mockups in design/mockups/christmas/). Not a button. It takes only the
			free space between the Timer button and the heating: if there isn't room for it, it's hidden (container
			queries below) rather than squeezing them. -->
		<div class="space">
			<div class="countdown" role="img" aria-label={countdownName(countdown)} class:today={countdown.kind === 'today'}>
				<TreeIcon />
				{#if countdown.kind === 'today'}
					<span class="word">Today</span>
				{:else}
					<span class="days tabular">{countdown.days}</span>
				{/if}
			</div>
		</div>
	{/if}

	<div class="readings">
		<!-- Inside, from the Nest (ADR 0013). Nothing until it's connected, as with no weather. Tapping it opens the
			Heating panel, to change the target. -->
		{#if heating}
			<div
				role="button"
				tabindex="0"
				aria-haspopup="dialog"
				aria-label="Heating, change the target"
				onclick={() => heatingPanel.show()}
				onkeydown={(e) => {
					if (e.key !== 'Enter' && e.key !== ' ') return;
					e.preventDefault();
					heatingPanel.show();
				}}
				class="heating"
				class:divided={weather}
				class:on={heating.reporting && heating.heating}
				class:problem={!heating.reporting}
			>
				<FlameIcon filled={heating.reporting && heating.heating} />
				{#if heating.reporting}
					<div class="temperature">{formatDegrees(heating.temperature)}°</div>
					<div>
						<div class="summary">{heatingSummary(heating)}</div>
						<div class="range">Inside{heating.humidity === null ? '' : ` · Humidity ${heating.humidity}%`}</div>
					</div>
				{:else}
					<!-- An old temperature is more misleading than none. -->
					<div class="temperature">–°</div>
					<div>
						<div class="summary">Heating</div>
						<div class="range">Not reporting{heating.since ? ` since ${showTime(heating.since)}` : ''}</div>
					</div>
				{/if}
			</div>
		{/if}

		{#if weather}
			<!-- Tapping it opens the Weather panel, with the next 12 hours and 7 days. -->
			<div
				role="button"
				tabindex="0"
				aria-haspopup="dialog"
				aria-label="Weather, open the forecast"
				onclick={() => weatherPanel.show()}
				onkeydown={(e) => {
					if (e.key !== 'Enter' && e.key !== ' ') return;
					e.preventDefault();
					weatherPanel.show();
				}}
				class="weather"
			>
				<WeatherIcon icon={weather.icon} />
				<div class="temperature">{weather.temperature}°</div>
				<div>
					<div class="summary">{weather.summary}</div>
					<div class="range">High {weather.high}° · Low {weather.low}°</div>
					<div class="range">Rain {weather.rainChance}% next {RAIN_HOURS} hours</div>
				</div>
			</div>
		{/if}
	</div>
</header>

<style>
	header {
		height: 128px;
		flex: none;
		display: flex;
		align-items: center;
		gap: 32px;
	}
	/* The heating and weather are never squeezed: a long timer name gives way first. */
	.readings {
		margin-left: auto;
		flex: none;
	}
	.weather .summary,
	.weather .range {
		white-space: nowrap;
	}
	.timer {
		flex: 0 1 auto;
		min-width: 0;
		height: 96px;
		max-width: 372px;
		box-sizing: border-box;
		padding: 0 28px;
		display: flex;
		align-items: center;
		gap: 16px;
		border: 2px solid var(--line);
		border-radius: 48px;
		background: none;
		color: var(--dim);
		font-family: inherit;
	}
	.timer .label {
		font-size: 28px;
		font-weight: 600;
	}
	.timer.running {
		color: var(--ink);
		padding: 0 22px;
		gap: 14px;
	}
	/* A timer rings (mockup G): amber with a bell. */
	.timer.done {
		border-color: var(--flame);
		background: var(--flame);
		color: var(--on-ink);
	}
	.timer.done .more {
		color: inherit;
	}
	.timer .left {
		flex: none;
		font-size: 52px;
		font-weight: 600;
		line-height: 1;
	}
	.timer .about {
		min-width: 0;
		display: flex;
		flex-direction: column;
		text-align: left;
	}
	.timer .name {
		font-size: 24px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.timer .more {
		font-size: 22px;
		color: var(--dim);
		white-space: nowrap;
	}
	/* The room between the Timer button and the heating, and no more: it shows only if its content fits. */
	.space {
		flex: 1 1 0;
		min-width: 0;
		height: 96px;
		container-type: inline-size;
	}
	.countdown {
		display: none;
		height: 100%;
		align-items: center;
		gap: 12px;
	}
	@container (min-width: 126px) {
		.countdown:not(.today) {
			display: flex;
		}
	}
	@container (min-width: 140px) {
		.countdown.today {
			display: flex;
		}
	}
	.countdown .days {
		font-size: 52px;
		font-weight: 600;
		line-height: 1;
	}
	.countdown .word {
		font-size: 28px;
		font-weight: 600;
	}
	.when,
	.readings,
	.heating,
	.weather {
		display: flex;
		align-items: center;
	}
	.readings {
		gap: 36px;
	}
	.heating {
		gap: 16px;
		color: var(--dim);
	}
	.heating.divided {
		height: 96px;
		padding-right: 36px;
		border-right: 2px solid var(--line);
	}
	.heating.on {
		color: var(--flame);
	}
	.heating .temperature {
		color: var(--ink);
	}
	.heating.problem .temperature {
		color: var(--dim);
	}
	.heating .summary {
		color: var(--ink);
		white-space: nowrap;
	}
	.heating.on .summary {
		color: var(--flame);
	}
	.heating .range {
		white-space: nowrap;
	}
	.heating.problem .range {
		color: var(--problem);
	}
	.when {
		gap: 28px;
	}
	.weather {
		gap: 16px;
	}
	.clock {
		font-size: 112px;
		font-weight: 600;
		line-height: 1;
		letter-spacing: -0.02em;
	}
	.weekday {
		font-size: 44px;
		font-weight: 600;
		line-height: 1.1;
	}
	.date {
		font-size: 28px;
		color: var(--dim);
		margin-top: 4px;
	}
	.temperature {
		font-size: 56px;
		font-weight: 600;
		line-height: 1;
	}
	.summary {
		font-size: 24px;
		font-weight: 600;
	}
	.range {
		font-size: 22px;
		color: var(--dim);
	}
</style>
