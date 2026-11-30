<script lang="ts">
	import { showTime } from '#lib/show-time.svelte.ts';
	import { formatWeekday, dayOfMonth } from '#lib/time.ts';
	import { weatherPanel } from '#lib/weather-panel.svelte.ts';
	import { WET, type Weather } from '#lib/weather.ts';
	import WeatherIcon from './WeatherIcon.svelte';

	// The Weather panel (mockups A and B in design/mockups/weather/), opened by tapping the weather in the header: now,
	// the next 12 hours and the next 7 days. It looks and closes like the Heating panel.

	let { weather }: { weather: Weather } = $props();

	let close: HTMLButtonElement | undefined = $state();
	$effect(() => close?.focus());

	const sun = $derived(`${weather.sun.kind === 'sunset' ? 'Sunset' : 'Sunrise'} ${showTime(weather.sun.at)}`);
	const dayLabel = (day: string, i: number) =>
		i === 0 ? 'Today' : `${formatWeekday(day, 'short')} ${dayOfMonth(day)}`;
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && weatherPanel.close()} />

<!-- Tapping anywhere outside the card closes it, as does Close. -->
<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && weatherPanel.close()}>
	<div class="card" role="dialog" aria-modal="true" aria-labelledby="weather-title">
		<div class="top">
			<h2 id="weather-title">Weather</h2>
			<button class="close" bind:this={close} onclick={() => weatherPanel.close()}>Close</button>
		</div>

		<div class="now">
			<WeatherIcon icon={weather.icon} size={104} />
			<div class="big">{weather.temperature}°</div>
			<div>
				<div class="what">{weather.summary}</div>
				<div class="more">High {weather.high}° · Low {weather.low}° · {sun}</div>
			</div>
		</div>

		<h3>Next 12 hours</h3>
		<div class="strip hours">
			{#each weather.hours as hour (hour.at)}
				<div class="cell" class:sunset={hour.sunset}>
					<div class="when">{showTime(hour.at)}</div>
					<WeatherIcon icon={hour.icon} size={52} />
					<div class="t">{hour.temperature}°</div>
					<div class="r" class:low={hour.rainChance < WET}>{hour.rainChance}%</div>
				</div>
			{/each}
		</div>

		<h3>Next {weather.days.length} days</h3>
		<div class="strip days">
			{#each weather.days as day, i (day.day)}
				<div class="cell" class:today={i === 0}>
					<div class="when">{dayLabel(day.day, i)}</div>
					<WeatherIcon icon={day.icon} size={52} />
					<div class="t">{day.high}° <small>{day.low}°</small></div>
					<div class="s">{day.summary}</div>
					<div class="r" class:low={day.rainChance < WET}>{day.rainChance}%</div>
				</div>
			{/each}
		</div>

		<div class="foot">
			<span>Weather data by Open-Meteo.com</span>
			<span>Updated {showTime(weather.updatedAt)}</span>
		</div>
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
	.card {
		width: 1440px;
		box-sizing: border-box;
		padding: 40px 48px;
		border: 4px solid var(--ink);
		border-radius: 36px;
		background: var(--card);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 28px;
		box-shadow: 0 24px 64px rgb(0 0 0 / 0.3);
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
	.close {
		height: 72px;
		padding: 0 32px;
		border: 2px solid currentColor;
		border-radius: 22px;
		background: none;
		font-size: 26px;
		font-weight: 700;
	}
	.now {
		display: flex;
		align-items: center;
		gap: 28px;
	}
	.big {
		font-size: 104px;
		font-weight: 700;
		line-height: 1;
	}
	.what {
		font-size: 36px;
		font-weight: 700;
	}
	.more {
		font-size: 26px;
		color: var(--dim);
		margin-top: 6px;
	}
	h3 {
		margin: 0 0 -12px;
		font-size: 30px;
		font-weight: 700;
	}
	.strip {
		display: grid;
		gap: 8px;
		background: var(--soft);
		border-radius: 28px;
		padding: 20px;
	}
	.hours {
		grid-template-columns: repeat(12, 1fr);
	}
	.days {
		grid-template-columns: repeat(7, 1fr);
	}
	.cell {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 8px 0;
		border-radius: 20px;
	}
	.cell.today {
		background: var(--card);
	}
	.when {
		font-size: 24px;
		font-weight: 600;
		color: var(--dim);
		white-space: nowrap;
	}
	.today .when {
		color: var(--ink);
	}
	.t {
		font-size: 38px;
		font-weight: 600;
		line-height: 1;
	}
	.t small {
		font-size: 26px;
		color: var(--dim);
		font-weight: 600;
	}
	.s {
		font-size: 21px;
		color: var(--dim);
		white-space: nowrap;
	}
	.r {
		font-size: 23px;
		font-weight: 700;
		color: var(--rain);
		white-space: nowrap;
	}
	.r.low {
		color: var(--dim);
		font-weight: 400;
	}
	/* A dashed line before the first hour after sunset. */
	.sunset {
		position: relative;
	}
	.sunset::before {
		content: '';
		position: absolute;
		left: -5px;
		top: 6px;
		bottom: 6px;
		border-left: 2px dashed var(--line);
	}
	.foot {
		font-size: 24px;
		color: var(--dim);
		display: flex;
		justify-content: space-between;
	}
</style>
