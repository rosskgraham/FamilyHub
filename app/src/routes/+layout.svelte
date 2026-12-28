<script lang="ts">
	// Figtree is served by the Hub itself, so it still shows when the Wi-Fi is down.
	import '@fontsource/figtree/400.css';
	import '@fontsource/figtree/500.css';
	import '@fontsource/figtree/600.css';
	import '@fontsource/figtree/700.css';
	import '../app.css';
	import Header from '#lib/components/Header.svelte';
	import NavBar from '#lib/components/NavBar.svelte';
	import EventDetail from '#lib/components/EventDetail.svelte';
	import HeatingPanel from '#lib/components/HeatingPanel.svelte';
	import WeatherPanel from '#lib/components/WeatherPanel.svelte';
	import TimerPanel from '#lib/components/TimerPanel.svelte';
	import Keyboard from '#lib/components/Keyboard.svelte';
	import Sleep from '#lib/components/Sleep.svelte';
	import Ringing from '#lib/components/Ringing.svelte';
	import { clock } from '#lib/clock.svelte.ts';
	import { eventDetail } from '#lib/event-detail.svelte.ts';
	import { heatingPanel } from '#lib/heating-panel.svelte.ts';
	import { weatherPanel } from '#lib/weather-panel.svelte.ts';
	import { timerPanel } from '#lib/timer-panel.svelte.ts';
	import { pinnedPhoto } from '#lib/pinned-photo.svelte.ts';
	import { hubAnswers } from '#lib/hub-answers.ts';
	import { IDLE_MS, latest, reloadsForRelease, returnsToToday } from '#lib/idle.ts';
	import { takesTyping } from '#lib/keyboard.ts';
	import { nextConversation, parseChange, RETURN_AFTER_ENDED_MS, returnTarget, type Conversation } from '#lib/voice.ts';
	import { isAsleep, sleepPalette } from '#lib/sleep.ts';
	import { ringingAlarms } from '#lib/alarms.ts';
	import { isCleared, ringing as ringingTimers } from '#lib/timers.ts';
	import { cssVariables, palettes } from '#lib/theme.ts';
	import { browser } from '$app/env';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { page, updated } from '$app/state';
	import { onMount } from 'svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// A finished timer rings until Stop, and clears itself after 30 minutes (AB#152): the page drops it when the clock
	// says so, without waiting for the server to be asked again.
	const timers = $derived(data.timers.filter((t) => !isCleared(t, clock.now)));
	const ringing = $derived(ringingTimers(timers, clock.now));
	// An alarm rings from its time, and clears itself after 30 minutes, the same way (AB#153).
	const alarmsRinging = $derived(ringingAlarms(data.alarms, clock.now));

	// The Hub is designed at 1920×1080 and scaled to fit whatever window it's in.
	const WIDTH = 1920;
	const HEIGHT = 1080;
	let innerWidth = $state(WIDTH);
	let innerHeight = $state(HEIGHT);
	const scale = $derived(Math.min(innerWidth / WIDTH, innerHeight / HEIGHT));
	const left = $derived((innerWidth - WIDTH * scale) / 2);
	const top = $derived((innerHeight - HEIGHT * scale) / 2);

	// Overnight the Hub sleeps until it's touched, and goes back to Sleep two minutes after the last touch.
	// Only in the browser, which has the real clock and the touches.
	let lastTouch: Date | null = $state(null);
	// Someone adding by voice counts as being there too, for Sleep, the idle return and the release reload, but isn't a
	// touch: a touch during the conversation is how it knows to stay put afterwards (AB#164).
	let lastVoice: Date | null = $state(null);
	let conversation: Conversation | null = null;
	const lastActivity = $derived(latest(lastTouch, lastVoice));
	const asleep = $derived(browser && isAsleep(clock.now, lastActivity, data.sleepHours.sleep));
	const theme = $derived(asleep ? 'evening' : data.theme);
	function touched() {
		if (!asleep) lastTouch = new Date();
	}
	// A finger still sliding, as in a long game of Snake (AB#203), is someone there. Noted once a second at most.
	function slid(event: PointerEvent) {
		if (event.buttons && Date.now() - (lastTouch?.getTime() ?? 0) >= 1000) touched();
	}

	// In Lights out the screen is dark, and Chromium can't see a touch then, so the Pi's screen service lights the screen
	// and tells the Hub. Asleep, the page asks every second, and wakes for a touch it hasn't seen yet.
	let screenTouches: number | null = null;
	$effect(() => {
		if (!asleep) return;
		const ask = async () => {
			try {
				const { touches } = (await (await fetch('/api/screen')).json()) as { touches: number };
				if (screenTouches !== null && touches !== screenTouches) lastTouch = new Date();
				screenTouches = touches;
			} catch {
				// The Hub's server is restarting, as for a new release: ask again in a second.
			}
		};
		ask();
		const timer = setInterval(ask, 1000);
		return () => clearInterval(timer);
	});

	// Two minutes untouched, the Hub goes back to the Today view, keeping a `?theme=` preview. Only once its server
	// answers, so going home while a release restarts it never lands on the browser's error page (AB#41).
	const loadedAt = new Date();
	let goingHome = false;
	$effect(() => {
		// The clock is read first, so this runs again each second even while an answer is awaited.
		if (
			!browser ||
			!returnsToToday(page.url.pathname, clock.now, lastActivity ?? loadedAt, asleep, !!pinnedPhoto.shown) ||
			goingHome
		)
			return;
		const theme = page.url.searchParams.get('theme');
		goingHome = true;
		// Whether or not its "ended" ever came, this conversation is over.
		conversation = null;
		void hubAnswers()
			.then(async (answers) => {
				if (answers) await goto(theme ? `/?theme=${theme}` : '/');
			})
			.finally(() => (goingHome = false));
	});

	// While the on-screen keyboard is open, the page slides up so the form being typed in stays above it.
	let lift = $state(0);

	// An Event's detail, the Heating, Weather and Timers panels close on their own like everything else: two minutes untouched, on going
	// to sleep, or on leaving the page they were opened from.
	$effect(() => {
		if (!eventDetail.shown && !heatingPanel.open && !weatherPanel.open && !timerPanel.open) return;
		if (asleep || clock.now.getTime() - (lastActivity ?? loadedAt).getTime() >= IDLE_MS) {
			eventDetail.close();
			heatingPanel.close();
			weatherPanel.close();
			timerPanel.close();
		}
	});
	// With no forecast for 3 hours the header shows no weather, so there is nothing to tap, and an open panel closes.
	$effect(() => {
		if (!data.weather) weatherPanel.close();
	});
	afterNavigate(() => {
		eventDetail.close();
		heatingPanel.close();
		weatherPanel.close();
		timerPanel.close();
	});

	// The Pi installs a new release by itself (ADR 0004). Once the Hub's been left alone, load its code too.
	$effect(() => {
		if (
			browser &&
			reloadsForRelease(
				updated.current,
				page.url.pathname,
				clock.now,
				lastActivity ?? loadedAt,
				ringing.length > 0 || !!pinnedPhoto.shown,
				conversation !== null && lastVoice !== null && clock.now.getTime() - lastVoice.getTime() < IDLE_MS
			)
		)
			location.reload();
	});

	// Check for changes every minute, when the Hub's server answers. While a release restarts it, the screen keeps what
	// it shows and tries again a minute later (AB#41).
	onMount(() => {
		const timer = setInterval(async () => {
			if (await hubAnswers()) await invalidateAll();
		}, 60_000);
		return () => clearInterval(timer);
	});

	// With live updates, the server says when a list changes on a phone, and the screen loads it again at once.
	onMount(() => {
		if (!data.liveUpdates) return;
		const changes = new EventSource('/api/changes');
		changes.onmessage = ({ data }) => {
			const change = parseChange(String(data));
			if ('alexa' in change) return change.alexa === 'started' ? conversationStarted() : conversationEnded();
			// A change heard during a conversation keeps the screen on Shopping, as a started does.
			if (conversation && change.list === 'shopping') lastVoice = new Date();
			void invalidateAll();
		};
		return () => {
			changes.close();
			clearTimeout(returnTimer);
		};
	});

	// Someone starts talking to the Alexa skill: show the Shopping list, so whoever is in the kitchen can watch items
	// arrive, and go back afterwards (AB#164). Not while someone is typing at the wall, or a photo is pinned (AB#166). Ringing stays over everything,
	// so Stop shows the Shopping list beneath it.
	let returnTimer: ReturnType<typeof setTimeout> | undefined;
	function conversationStarted() {
		if (takesTyping(document.activeElement) || pinnedPhoto.shown) return;
		clearTimeout(returnTimer);
		const now = new Date();
		conversation = nextConversation(conversation, now, page.url.pathname + page.url.search, lastTouch);
		lastVoice = now;
		eventDetail.close();
		heatingPanel.close();
		weatherPanel.close();
		timerPanel.close();
		if (page.url.pathname !== '/shopping') void goto('/shopping');
	}
	function conversationEnded() {
		if (!conversation) return;
		clearTimeout(returnTimer);
		// A short pause, so the last item is seen.
		returnTimer = setTimeout(() => {
			const target = returnTarget(conversation, page.url.pathname, lastTouch);
			conversation = null;
			if (target) void goto(target);
		}, RETURN_AFTER_ENDED_MS);
	}
</script>

<svelte:head>
	<title>FamilyHub</title>
	<!-- static/logo.svg, a copy of site/logo.svg (AB#95). -->
	<link rel="icon" href="/logo.svg" type="image/svg+xml" />
</svelte:head>

<!-- No long press or right-click shows Chromium's menu anywhere on the Hub (AB#74). -->
<svelte:window
	bind:innerWidth
	bind:innerHeight
	onpointerdowncapture={touched}
	onpointermovecapture={slid}
	oncontextmenu={(e) => e.preventDefault()}
/>

<!-- The theme changes within a minute of sunset or sunrise, when the page next checks for changes. -->
<div class="hub {theme}" style={cssVariables(palettes[theme])} style:background={asleep ? sleepPalette.bg : null}>
	<div
		class="stage"
		class:lifted={lift > 0}
		style:--lift="-{lift}px"
		style:transform="translate({left}px, {top}px) scale({scale})"
	>
		<Header weather={data.weather} heating={data.heating} {timers} />
		<main>{@render children()}</main>
		<NavBar />
		{#if eventDetail.shown}<EventDetail shown={eventDetail.shown} />{/if}
		{#if heatingPanel.open && data.heating}<HeatingPanel heating={data.heating} />{/if}
		{#if weatherPanel.open && data.weather}<WeatherPanel weather={data.weather} />{/if}
		{#if timerPanel.open}<TimerPanel {timers} alarms={data.alarms} />{/if}
		{#if pinnedPhoto.shown}
			<!-- A photo pinned full screen: a tap on it, or the X, closes it. Under Sleep and Ringing. -->
			<div class="pinned" role="dialog" aria-label="Pinned photo">
				<button class="photo" aria-label="Tap to close" onclick={() => pinnedPhoto.close()}>
					<img src={pinnedPhoto.shown.src} alt={pinnedPhoto.shown.alt} />
				</button>
				<button class="x" aria-label="Close photo" onclick={() => pinnedPhoto.close()}>
					<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
				</button>
			</div>
		{/if}
		<Keyboard bind:lift />
		{#if asleep}
			<Sleep events={data.sleep.events} owners={data.sleep.owners} onwake={() => (lastTouch = new Date())} />
		{/if}
		<!-- Over everything, Sleep and the keyboard too; in Sleep it's drawn in the Sleep colours. -->
		<Ringing {ringing} {timers} alarms={alarmsRinging} night={asleep} />
	</div>
</div>

<style>
	.hub {
		position: fixed;
		inset: 0;
		background: var(--bg);
		color: var(--ink);
		color-scheme: light;
	}
	.hub.evening {
		color-scheme: dark;
	}
	.stage {
		position: absolute;
		left: 0;
		top: 0;
		width: 1920px;
		height: 1080px;
		box-sizing: border-box;
		padding: 32px;
		display: flex;
		flex-direction: column;
		gap: 24px;
		transform-origin: 0 0;
	}
	.stage > :global(header),
	.stage > main,
	.stage > :global(footer) {
		transition: translate 0.2s ease-out;
	}
	.lifted > :global(header),
	.lifted > main,
	.lifted > :global(footer) {
		translate: 0 var(--lift);
	}
	.pinned {
		position: absolute;
		inset: 0;
		z-index: 9;
		background: #000;
	}
	.pinned .photo {
		width: 100%;
		height: 100%;
		padding: 0;
		border: none;
		background: none;
		display: block;
	}
	.pinned img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	.pinned .x {
		position: absolute;
		top: 32px;
		right: 32px;
		width: 88px;
		height: 88px;
		border-radius: 44px;
		border: none;
		background: rgba(0, 0, 0, 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.pinned .x path {
		stroke: #fff;
		stroke-width: 2.5;
		stroke-linecap: round;
		fill: none;
	}
	main {
		flex: 1;
		min-height: 0;
		display: flex;
	}
</style>
