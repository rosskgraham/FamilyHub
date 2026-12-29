<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { clock } from '#lib/clock.svelte.ts';
	import { alarmLabel, type Alarm } from '#lib/alarms.ts';
	import { ring } from '#lib/ring.ts';
	import { showTime } from '#lib/show-time.svelte.ts';
	import { ukTime, dayKey } from '#lib/time.ts';
	import {
		finishedAgo,
		formatLeft,
		soundDue,
		soonestFirst,
		timeLeft,
		timerLabel,
		formatLength,
		type Timer
	} from '#lib/timers.ts';
	import BellIcon from './BellIcon.svelte';
	import TimerIcon from './TimerIcon.svelte';

	// A finished timer rings (mockups D and E in design/mockups/timers/): the whole screen over any view, panel, the
	// keyboard and Sleep, with the ring sound every few seconds for 2 minutes. The earliest finished shows first; Stop
	// shows the next. An alarm at a time of day rings the same way (AB#153), with a bell and its time, and +5 min where
	// a timer has +1 min. `night` draws it in the Sleep colours, so it isn't a glare in the dark (AB#152).

	let {
		ringing,
		timers,
		alarms = [],
		night
	}: { ringing: Timer[]; timers: Timer[]; alarms?: Alarm[]; night: boolean } = $props();

	// What's ringing, the earliest first.
	type Item = { kind: 'timer'; at: string; timer: Timer } | { kind: 'alarm'; at: string; alarm: Alarm };
	const items = $derived<Item[]>(
		[
			...ringing.map((timer): Item => ({ kind: 'timer', at: timer.endsAt, timer })),
			...alarms.map((alarm): Item => ({ kind: 'alarm', at: alarm.nextAt!, alarm }))
		].sort((a, b) => a.at.localeCompare(b.at))
	);

	const first = $derived(items[0]);
	const title = $derived(
		!first
			? ''
			: first.kind === 'timer'
				? `${timerLabel(first.timer)} is done`
				: `Alarm ${showTime(ukTime(dayKey(new Date(first.at)), first.alarm.time))}`
	);
	const sub = $derived(
		!first
			? ''
			: first.kind === 'timer'
				? `${first.timer.name ? `${formatLength(first.timer.minutes)} timer · ` : ''}finished ${finishedAgo(first.timer, clock.now)} ago`
				: `${first.alarm.name ? `${alarmLabel(first.alarm)} · ` : ''}rang ${finishedAgo({ endsAt: first.at }, clock.now)} ago`
	);
	// The others still counting down, along the bottom.
	const others = $derived(soonestFirst(timers).filter((t) => !ringing.includes(t) && timeLeft(t, clock.now) > 0));

	// The ring plays when it starts, and again every few seconds, from what the clock says, so a page that was
	// reloaded partway through rings on at once.
	let lastRang: Date | null = null;
	$effect(() => {
		const at = clock.now;
		if (
			soundDue(
				items.map((i) => ({ endsAt: i.at })),
				at,
				lastRang
			)
		) {
			lastRang = at;
			ring();
		}
	});

	async function ask(url: string, method: string) {
		try {
			await fetch(url, { method });
		} catch {
			// The Hub's server is restarting: the screen keeps ringing, and the tap can be made again.
		}
		await invalidateAll();
	}
</script>

{#if first}
	<div id="ringing" class="ringing" class:night role="alertdialog" aria-modal="true" aria-labelledby="ringing-title">
		<div class="icon">
			{#if night || first.kind === 'alarm'}<BellIcon size={112} />{:else}<TimerIcon size={112} />{/if}
		</div>
		<h2 id="ringing-title" class="what">{title}</h2>
		<div class="sub tabular">{sub}</div>
		<div class="acts">
			{#if first.kind === 'timer'}
				<button class="plus" onclick={() => ask(`/api/timers/${first.timer.id}/minute`, 'POST')}>+1 min</button>
				<button class="stop" onclick={() => ask(`/api/timers/${first.timer.id}`, 'DELETE')}>Stop</button>
			{:else}
				<button class="plus" onclick={() => ask(`/api/alarms/${first.alarm.id}/snooze`, 'POST')}>+5 min</button>
				<button class="stop" onclick={() => ask(`/api/alarms/${first.alarm.id}/stop`, 'POST')}>Stop</button>
			{/if}
		</div>
		{#if items.length > 1 || others.length > 0}
			<div class="also">
				{#if items.length > 1}<span>{items.length - 1} more finished</span>{/if}
				{#each others as other (other.id)}
					<span>{timerLabel(other)} · <span class="tabular">{formatLeft(timeLeft(other, clock.now))}</span> left</span>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.ringing {
		position: absolute;
		inset: 0;
		z-index: 20;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 26px;
		/* Amber in both themes (the flame's), the text on it from the theme: white in Day, near-black in Evening. */
		--ring: var(--flame);
		background: var(--ring);
		color: var(--on-ink);
		text-align: center;
	}
	.ringing.night {
		background: #05070a;
		color: #ffb547;
		--ring: #05070a;
	}
	.icon {
		width: 200px;
		height: 200px;
		border-radius: 50%;
		border: 6px solid currentColor;
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow:
			0 0 0 26px rgb(255 255 255 / 0.18),
			0 0 0 56px rgb(255 255 255 / 0.09);
	}
	.night .icon {
		box-shadow:
			0 0 0 26px rgb(255 181 71 / 0.16),
			0 0 0 56px rgb(255 181 71 / 0.07);
	}
	.what {
		margin: 40px 0 0;
		max-width: 1700px;
		font-size: 132px;
		font-weight: 700;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	.sub {
		font-size: 40px;
		font-weight: 600;
		opacity: 0.9;
	}
	.acts {
		display: flex;
		gap: 28px;
		margin-top: 36px;
	}
	button {
		height: 160px;
		border-radius: 44px;
		font-family: inherit;
		font-weight: 700;
		cursor: pointer;
	}
	.plus {
		width: 280px;
		border: 4px solid currentColor;
		background: none;
		color: inherit;
		font-size: 44px;
	}
	.stop {
		width: 520px;
		border: 0;
		background: var(--on-ink);
		color: var(--ring);
		font-size: 64px;
	}
	.night .stop {
		background: #ffb547;
		color: #05070a;
	}
	.also {
		position: absolute;
		bottom: 44px;
		display: flex;
		gap: 40px;
		font-size: 28px;
		font-weight: 600;
		opacity: 0.85;
	}
</style>
