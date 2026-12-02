<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { clock } from '#lib/clock.svelte.ts';
	import {
		addedLine,
		CONTROLS_MS,
		currentSlide,
		nextSlide,
		photoDate,
		SLIDE_MS,
		startSlideshow
	} from '#lib/photos.ts';
	import { showTime } from '#lib/show-time.svelte.ts';
	import { dayKey, formatDayMonth, formatWeekday } from '#lib/time.ts';
	import { untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import type { PageProps } from './$types';

	// The slideshow (AB#146, mockups C and C2): the whole screen, every photo once, shuffled, about 10 seconds each. It
	// only ever starts from a tap, stays on past the two-minute return to Today, and ends when it's closed or Sleep starts
	// (see the layout and idle.ts).
	let { data }: PageProps = $props();

	const ids = $derived(data.photos.map((p) => p.id));
	let show = $state(
		untrack(() =>
			startSlideshow(
				data.photos.map((p) => p.id),
				page.url.searchParams.get('from')
			)
		)
	);
	const photo = $derived(data.photos.find((p) => p.id === currentSlide(show)) ?? null);
	const now = $derived(new Date(data.now));
	const today = $derived(dayKey(clock.now));

	// A tap pauses it and shows the controls, for a few seconds, then it plays on.
	let paused = $state(false);
	let pauseTimer: ReturnType<typeof setTimeout> | undefined;
	function tapped() {
		paused = true;
		clearTimeout(pauseTimer);
		pauseTimer = setTimeout(play, CONTROLS_MS);
	}
	function play() {
		clearTimeout(pauseTimer);
		paused = false;
	}

	// The next photo after 10 seconds of this one, unless paused. A photo deleted meanwhile is skipped at once.
	$effect(() => {
		if (paused) return;
		void show.at;
		void show.order;
		const timer = setTimeout(() => (show = nextSlide(show, ids)), SLIDE_MS);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (!photo && ids.length > 0) show = untrack(() => nextSlide(show, ids));
	});

	// The next photo in the round is loaded ahead, so it shows without a pause.
	$effect(() => {
		const next = data.photos.find((p) => p.id === show.order[show.at + 1]);
		if (next) new Image().src = next.src;
	});

	$effect(() => () => clearTimeout(pauseTimer));

	function close() {
		const theme = page.url.searchParams.get('theme');
		goto(theme ? `/photos?theme=${theme}` : '/photos');
	}

	// With no photos, there's nothing to show: back to the tab, which says how to add them.
	$effect(() => {
		if (data.photos.length === 0) close();
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="show" onclick={() => (paused ? play() : tapped())} aria-label="Slideshow">
	{#if photo}
		{#key photo.id}
			<div class="slide" transition:fade={{ duration: 600 }}>
				<img class="blur" src={photo.src} alt="" />
				<img class="photo" src={photo.src} alt="Photo from {photoDate(photo, now)}" />
			</div>
		{/key}
	{/if}

	<div class="clock" class:top={paused}>
		<b class="tabular">{showTime(clock.now)}</b>
		<span>{formatWeekday(today, 'long')} {formatDayMonth(today)}</span>
	</div>

	{#if paused && photo}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div class="controls" role="group" aria-label="Slideshow controls" onclick={(e) => e.stopPropagation()}>
			<button class="pill" onclick={close}>Close</button>
			<button class="pill ghost" onclick={play}>
				<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
				Play
			</button>
			<div class="meta">
				<b>{photoDate(photo, now)}</b>
				{addedLine(photo, data.owners, now)} · {show.at + 1} of {show.order.length}
			</div>
		</div>
	{/if}
</div>

<style>
	.show {
		position: fixed;
		inset: 0;
		z-index: 9;
		background: #000;
		overflow: hidden;
		color: #fff;
	}
	.slide {
		position: absolute;
		inset: 0;
	}
	.slide img {
		position: absolute;
		width: 100%;
		height: 100%;
		display: block;
	}
	/* A portrait photo sits on a soft, dark, blurred copy of itself. */
	.blur {
		inset: -60px;
		width: calc(100% + 120px) !important;
		height: calc(100% + 120px) !important;
		object-fit: cover;
		filter: blur(40px) brightness(0.55);
	}
	.photo {
		inset: 0;
		object-fit: contain;
	}
	.clock {
		position: absolute;
		right: 48px;
		bottom: 36px;
		text-align: right;
		text-shadow: 0 2px 12px rgba(0, 0, 0, 0.6);
	}
	.clock.top {
		bottom: auto;
		top: 36px;
	}
	.clock b {
		display: block;
		font-size: 72px;
		font-weight: 600;
		line-height: 1;
	}
	.clock span {
		font-size: 26px;
		opacity: 0.9;
	}
	.controls {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 200px;
		box-sizing: border-box;
		padding: 0 48px 40px;
		background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
		display: flex;
		align-items: flex-end;
		gap: 18px;
	}
	.pill {
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		border: none;
		background: rgba(255, 255, 255, 0.92);
		color: #161b22;
		font: inherit;
		font-size: 28px;
		font-weight: 700;
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.pill svg {
		fill: currentColor;
	}
	.pill.ghost {
		background: rgba(255, 255, 255, 0.18);
		color: #fff;
	}
	.meta {
		margin-left: 24px;
		align-self: center;
		margin-top: 60px;
		font-size: 26px;
		line-height: 1.35;
	}
	.meta b {
		display: block;
		font-size: 30px;
	}
</style>
