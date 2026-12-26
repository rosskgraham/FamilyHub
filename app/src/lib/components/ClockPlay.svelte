<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { ringingAlarms } from '#lib/alarms.ts';
	import { chime } from '#lib/chime.ts';
	import { clock } from '#lib/clock.svelte.ts';
	import {
		awayFrom,
		awayLabel,
		CLOCK_SHOWS_MS,
		closestTry,
		earlyOrLate,
		formatHundredths,
		longestTry,
		MAX_TRIES,
		tryTime,
		type ClockGame
	} from '#lib/clock-game.ts';
	import type { Household, Owner } from '#lib/household.ts';
	import { ringing } from '#lib/timers.ts';
	import { STREAK_SHOWN_FROM } from '#lib/word-game.ts';
	import Badge from './Badge.svelte';
	import Star from './Star.svelte';

	// A game of Stop the clock (AB#132, boards M and N). The try is timed here, from touch to touch, and a Member's is
	// sent to the Hub once it's over, so one that's interrupted is never used up. A guest's tries live only on this page.
	let {
		owner,
		game: start,
		member,
		owners,
		guest
	}: {
		owner: Owner;
		game: ClockGame;
		/** The Member playing. Not for a guest. */
		member?: string;
		owners?: Household;
		/** A guest's practice day, in words. */
		guest?: { label: string };
	} = $props();

	// The game as the Hub last sent it: after each try, and each minute with the page's data.
	let game = $derived(start);

	/** A try under way: when it started, and the day and target time it's for, as midnight may pass before it ends. */
	let running = $state.raw<{ from: number; day: string; target: number } | null>(null);
	let elapsed = $state(0);
	let saving = $state(false);
	/** The last try, until the next one starts, with the target time it was for. */
	let last = $state.raw<{ time: number; target: number } | null>(null);
	let problem = $state<string | null>(null);
	/** The game once its last try is in, kept as it was until the ending closes, even past midnight. */
	let ended = $state.raw<ClockGame | null>(null);

	const shown = $derived(ended ?? game);
	const finished = $derived(shown.tries.length >= MAX_TRIES);
	const target = $derived(running?.target ?? shown.target);
	const best = $derived(closestTry(shown.tries, shown.target));
	const mine = $derived(shown.cards.find((c) => c.member === member));
	const leads = $derived(finished && !!mine?.leads);
	const streakLine = $derived((mine?.streak ?? 0) >= STREAK_SHOWN_FROM ? ` · ${mine!.streak} days in a row` : '');
	const progress = $derived(finished ? 'finished' : `try ${shown.tries.length + 1} of ${MAX_TRIES}`);
	// Everyone today, the closest first, then whoever hasn't played.
	const everyone = $derived([...shown.cards].sort((a, b) => (a.away ?? Infinity) - (b.away ?? Infinity) || 0));

	const hidden = $derived(running !== null && elapsed >= CLOCK_SHOWS_MS);
	const face = $derived(
		finished
			? formatHundredths(shown.tries[best]!)
			: running
				? hidden
					? '?.?'
					: (Math.floor(elapsed / 100) / 10).toFixed(1)
				: last === null
					? '0.0'
					: formatHundredths(last.time)
	);

	// Start, Stop and Done share a place, so a double tap would press the next one too: starting a try, or closing the
	// ending unread. A button takes no touch until it's been there this long.
	const SETTLE_MS = 500;
	let changedAt = -Infinity;
	const settled = (at: number) => at - changedAt >= SETTLE_MS;

	let frame = 0;
	let overrun: ReturnType<typeof setTimeout> | undefined;

	function stopRunning() {
		cancelAnimationFrame(frame);
		clearTimeout(overrun);
		running = null;
	}

	function tick() {
		if (!running) return;
		elapsed = performance.now() - running.from;
		frame = requestAnimationFrame(tick);
	}

	// The event's own time is when the finger touched, even if the page was busy and heard of it late.
	function startTry(event: PointerEvent) {
		if (running || saving || finished || !settled(event.timeStamp)) return;
		running = { from: event.timeStamp, day: game.day, target: game.target };
		changedAt = event.timeStamp;
		elapsed = 0;
		last = null;
		problem = null;
		const longest = longestTry(game.target) * 10;
		// Never stopped, the try ends by itself and is used up.
		overrun = setTimeout(() => endTry(longest), longest - (performance.now() - event.timeStamp));
		tick();
	}

	function stopTry(event: PointerEvent) {
		if (!running || !settled(event.timeStamp)) return;
		void endTry(event.timeStamp - running.from);
	}

	async function endTry(ms: number) {
		if (!running) return;
		const { day, target } = running;
		const time = tryTime(ms, target);
		stopRunning();
		last = { time, target };
		if (guest) game = { ...game, tries: [...game.tries, time] };
		else await save(day, time);
		changedAt = performance.now();
		if (game.tries.length >= MAX_TRIES) ended = game;
	}

	async function save(day: string, time: number) {
		saving = true;
		try {
			const response = await fetch('/api/games/clock', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ member, day, time })
			});
			const result = await response.json().catch(() => null);
			if (response.ok && result?.ok) {
				game = result.game;
			} else {
				last = null;
				problem =
					result?.problem === 'not today'
						? 'It’s past midnight, so that try didn’t count. There’s a new time.'
						: 'That try didn’t save, so it isn’t used up.';
				await invalidateAll();
			}
		} catch {
			last = null;
			problem = 'Couldn’t reach the Hub, so that try isn’t used up.';
		}
		saving = false;
	}

	// A timer or alarm ringing covers the screen, so the try is dropped, and not used up.
	const interrupted = $derived(
		ringing(page.data.timers, clock.now).length > 0 || ringingAlarms(page.data.alarms, clock.now).length > 0
	);
	$effect(() => {
		if (!running || !interrupted) return;
		stopRunning();
		problem = 'That try was interrupted, so it isn’t used up.';
	});
	// Leaving the page drops it too.
	onDestroy(() => {
		if (running) stopRunning();
	});

	// The ending closes by its button or by itself, never by a tap anywhere else (AB#133).
	const SHOW_ENDING_MS = 12_000;
	const close = () => goto('/games/clock', { invalidateAll: true });
	// Stop acts on touch down, so the finger that stopped the last try lifts over Done, which gets the click. Only a press
	// that began on Done, once it had settled, closes the ending. A click with no press is a keyboard's.
	let donePressed = false;
	const pressDone = (event: PointerEvent) => (donePressed = settled(event.timeStamp));
	const done = (event: MouseEvent) => {
		if (donePressed || (event.detail === 0 && settled(event.timeStamp))) void close();
	};
	$effect(() => {
		if (!finished) return;
		const timer = setTimeout(close, SHOW_ENDING_MS);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (leads) chime();
	});

	const BURST = 12;
</script>

<div class="play">
	<section class="clock" aria-label="Clock">
		<p class="aim">Stop at <b>{target}</b> seconds</p>
		<div class="face" class:hidden class:finished>
			<span role="timer">{face}</span>
			{#if leads}
				<span class="burst" aria-hidden="true">
					{#each { length: BURST } as _, i (i)}
						<span class="spark" style:--angle="{(360 / BURST) * (i + 0.5)}deg"><Star size={44} /></span>
					{/each}
				</span>
			{/if}
		</div>
		{#if finished}
			<p class="result" role="status">
				{leads ? 'Closest so far today!' : `Your closest was ${awayLabel(awayFrom(shown.tries[best]!, shown.target))}`}
			</p>
			<button class="done" onpointerdown={pressDone} onclick={done}>Done</button>
		{:else}
			<p class="hint" class:problem class:result={last !== null} role="status">
				{problem ??
					(last === null ? 'The clock hides after 2 seconds. Keep counting!' : earlyOrLate(last.time, last.target))}
			</p>
			<!-- On touch down, not on a click, which waits for the finger to lift. -->
			{#if running || saving}
				<button class="stop" onpointerdown={stopTry} disabled={saving}>Stop</button>
			{:else}
				<button class="start" onpointerdown={startTry}>Start</button>
			{/if}
		{/if}
	</section>

	<section class="side" class:finished>
		<div class="head">
			<Badge {owner} size={80} dashed={!!guest} />
			<div class="who">
				{#if guest}
					<h2>Guest’s practice clock</h2>
					<p>The time from {guest.label} · {progress} · not kept</p>
				{:else}
					<h2>{owner.name}’s stop the clock</h2>
					<p>{finished ? 'Finished today' : `Try ${shown.tries.length + 1} of ${MAX_TRIES}`}{streakLine}</p>
				{/if}
			</div>
			{#if !running && !saving && !finished}
				<a class="leave" href="/games/clock">{guest ? 'Stop' : 'Stop for now'}</a>
			{/if}
		</div>

		<ol class="tries" aria-label="Tries">
			{#each { length: MAX_TRIES } as _, i (i)}
				{@const time = shown.tries[i]}
				{#if time === undefined}
					<li class="to-come">Try {i + 1}</li>
				{:else}
					<li class:best={i === best}>
						<b>{formatHundredths(time)}</b>
						<span>{earlyOrLate(time, shown.target)}{i === best ? ' · best' : ''}</span>
					</li>
				{/if}
			{/each}
		</ol>

		{#if finished && !guest && owners}
			<h3 id="today-title">Today</h3>
			<ul aria-labelledby="today-title">
				{#each everyone as card (card.member)}
					{@const who = owners[card.member]!}
					<li>
						<Badge owner={who} size={44} />
						<span class="name">{who.name}</span>
						<span class:leads={card.leads}>
							{card.away === null ? 'Not played yet' : awayLabel(card.away)}{card.leads ? ' · closest so far' : ''}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="note">{finished && !guest ? 'The closest at midnight gets the win.' : 'Your closest try counts.'}</p>
	</section>
</div>

<style>
	.play {
		flex: 1;
		min-width: 0;
		display: flex;
		gap: 24px;
	}
	section {
		box-sizing: border-box;
		border-radius: 28px;
		background: var(--card);
		display: flex;
		flex-direction: column;
		padding: 28px 32px;
	}
	p,
	h2,
	h3 {
		margin: 0;
	}
	.clock {
		width: 1000px;
		flex: none;
		align-items: center;
		justify-content: center;
		gap: 28px;
	}
	.aim {
		font-size: 32px;
		font-weight: 600;
	}
	.aim b {
		font-size: 56px;
	}
	.face {
		position: relative;
		height: 200px;
		display: flex;
		align-items: center;
		font-size: 180px;
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.face.hidden {
		color: var(--dim);
	}
	.face.finished {
		color: var(--word-right);
	}
	/* Round the time in an oval, clear of it and of the words above and below. */
	.burst {
		position: absolute;
		top: 42%;
		left: 50%;
	}
	.spark {
		position: absolute;
		margin: -22px 0 0 -22px;
		line-height: 0;
		transform: translate(calc(cos(var(--angle)) * 380px), calc(sin(var(--angle)) * 97px));
		animation: fly 900ms ease-out;
	}
	@keyframes fly {
		from {
			transform: scale(0.2);
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spark {
			animation: none;
		}
	}
	.hint,
	.result {
		height: 54px;
		display: flex;
		align-items: center;
	}
	.hint {
		font-size: 28px;
		color: var(--dim);
	}
	.result {
		font-size: 44px;
		font-weight: 700;
		color: var(--ink);
	}
	.hint.problem {
		font-size: 30px;
		font-weight: 600;
		color: var(--problem);
	}
	.clock button {
		width: 800px;
		height: 240px;
		border: none;
		border-radius: 40px;
		font: inherit;
		font-size: 88px;
		font-weight: 700;
		touch-action: none;
	}
	.start {
		background: var(--word-right);
		color: var(--on-word-right);
	}
	.stop {
		background: var(--danger);
		color: var(--on-danger);
	}
	.done {
		background: var(--ink);
		color: var(--on-ink);
	}
	.side {
		flex: 1;
		min-width: 0;
		gap: 20px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 20px;
	}
	.who {
		flex: 1;
		min-width: 0;
	}
	h2 {
		font-size: 36px;
		line-height: 1.1;
	}
	.who p {
		margin-top: 4px;
		font-size: 26px;
		color: var(--dim);
	}
	.leave {
		flex: none;
		height: 72px;
		box-sizing: border-box;
		padding: 0 28px;
		border-radius: 36px;
		border: 2px solid var(--line);
		display: flex;
		align-items: center;
		font-size: 26px;
		font-weight: 600;
	}
	ol,
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.tries li {
		height: 96px;
		box-sizing: border-box;
		padding: 0 28px;
		border-radius: 18px;
		background: var(--bg);
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 28px;
	}
	.finished .tries li {
		height: 72px;
	}
	.tries b {
		font-size: 44px;
		font-variant-numeric: tabular-nums;
	}
	.tries li.best {
		background: color-mix(in srgb, var(--word-right) 16%, var(--card));
	}
	.tries li.to-come {
		background: none;
		border: 2px dashed var(--line);
		color: var(--dim);
	}
	h3 {
		margin-top: 4px;
		font-size: 30px;
	}
	ul li {
		display: flex;
		align-items: center;
		gap: 16px;
		font-size: 28px;
	}
	.name {
		flex: 1;
		font-weight: 600;
	}
	.leads {
		font-weight: 700;
	}
	.note {
		margin-top: auto;
		font-size: 24px;
		color: var(--dim);
	}
</style>
