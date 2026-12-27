<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { ringingAlarms } from '#lib/alarms.ts';
	import { clock } from '#lib/clock.svelte.ts';
	import { draw, drawPicture, newPacer, newScenery, paceOf, PICTURE } from '#lib/family-wars-scene.ts';
	import {
		celebrate,
		choose,
		foodOf,
		FOODS,
		HEARTS,
		HEIGHT,
		letGo,
		newGame,
		other,
		step,
		STEP,
		WIDTH,
		winner,
		type Food,
		type Game,
		type Point,
		type Pull,
		type Side
	} from '#lib/family-wars.ts';
	import type { Owner } from '#lib/household.ts';
	import { ringing } from '#lib/timers.ts';
	import Badge from './Badge.svelte';

	// Family Wars (AB#198): choosing two players, the food fight, and its ending. It's all on this page and nothing is
	// kept, so leaving the page ends the game.
	let { choices }: { choices: Owner[] } = $props();

	/** Who's been tapped, by id: on the left, then on the right. */
	let picked = $state.raw<string[]>([]);
	const chosen = $derived(picked.flatMap((id) => choices.find((owner) => owner.id === id) ?? []));
	/** The two playing, kept as they were at the start, as the Hub loads its pages again each minute. */
	let players = $state.raw<[Owner, Owner] | null>(null);

	// A third choice replaces the last one.
	function pick(id: string) {
		picked = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked.slice(0, 1), id];
	}

	// The game moves on many times a second, so it isn't reactive. What's shown over the canvas changes only when its
	// phase does, or a food is chosen.
	let game: Game | null = null;
	let pull: Pull | null = null;
	let shown = $state.raw<ReturnType<typeof look> | null>(null);

	const look = (game: Game) => ({
		phase: game.phase,
		turn: game.turn,
		food: foodOf(game),
		wind: game.wind,
		throws: game.throws,
		landing: game.landing,
		hearts: game.fighters.map((f) => f.hearts)
	});

	const won = $derived(shown?.phase === 'over' && game ? winner(game) : null);
	const says = $derived.by(() => {
		if (!shown || !players) return '';
		if (shown.phase === 'aim') return `${players[shown.turn].name}: pull back and let go`;
		if (shown.phase !== 'rest') return '';
		if (shown.landing === 'hit') return `Splat! ${players[other(shown.turn)].name} is hit`;
		return shown.landing === 'off' ? 'Off the table!' : 'Missed!';
	});

	function start() {
		if (!players) {
			const [left, right] = chosen;
			if (!left || !right) return;
			players = [left, right];
		}
		pull = null;
		game = newGame(Math.random);
		shown = look(game);
	}

	function end() {
		game = null;
		pull = null;
		shown = null;
		players = null;
		picked = [];
	}

	function pickFood(food: Food) {
		if (!game || pull || paused) return;
		choose(game, food);
		shown = look(game);
	}

	// A timer or alarm ringing covers the screen, so the game waits, and a pull under way is dropped.
	const paused = $derived(
		ringing(page.data.timers, clock.now).length > 0 || ringingAlarms(page.data.alarms, clock.now).length > 0
	);
	$effect(() => {
		if (paused) pull = null;
	});

	// Nothing is drawn while nothing moves, so a change to what's shown sets the drawing going again.
	let wake = () => {};
	$effect(() => {
		void [paused, shown];
		wake();
	});

	let stage: HTMLElement;
	let canvas: HTMLCanvasElement;

	/** Where a touch is in the game, whatever size the Hub is drawn at. */
	function at(event: PointerEvent): Point {
		const box = canvas.getBoundingClientRect();
		return {
			x: ((event.clientX - box.left) / box.width) * WIDTH,
			y: ((event.clientY - box.top) / box.height) * HEIGHT
		};
	}

	/** The finger that's pulling. Any other is ignored. */
	let finger = -1;
	function press(event: PointerEvent) {
		if (game?.phase !== 'aim' || pull || paused) return;
		canvas.setPointerCapture(event.pointerId);
		finger = event.pointerId;
		const from = at(event);
		pull = { from, to: from };
	}
	function drag(event: PointerEvent) {
		if (pull && event.pointerId === finger) pull = { ...pull, to: at(event) };
	}
	function lift(event: PointerEvent) {
		if (!game || !pull || event.pointerId !== finger) return;
		letGo(game, { ...pull, to: at(event) });
		pull = null;
	}
	function cancel(event: PointerEvent) {
		if (event.pointerId === finger) pull = null;
	}

	onMount(() => {
		const context = canvas.getContext('2d')!;
		const scenery = newScenery(() => {
			const blank = document.createElement('canvas');
			blank.width = WIDTH;
			blank.height = HEIGHT;
			return blank.getContext('2d')!;
		});
		const drawsAt = newPacer();
		const calm = matchMedia('(prefers-reduced-motion: reduce)');
		// Kept up to date by the browser, so a change of theme shows at once.
		const style = getComputedStyle(stage);
		let last: number | null = null;
		let owed = 0;
		let frame = 0;
		function next(now: number) {
			frame = 0;
			// After a long gap, such as a busy moment, the game carries on rather than catching up.
			if (game && !paused) owed += Math.min(0.1, (now - (last ?? now)) / 1000);
			last = now;
			while (game && owed >= STEP) {
				step(game, Math.random);
				owed -= STEP;
				if (game.phase === 'over' && shown?.phase !== 'over' && !calm.matches) celebrate(game, Math.random);
				if (game.phase !== shown?.phase) shown = look(game);
			}
			const pace = paceOf(game, pull, paused);
			if (drawsAt(pace, now))
				draw(context, scenery, game, pull, {
					dark: style.colorScheme === 'dark',
					colours: [style.getPropertyValue('--left'), style.getPropertyValue('--right')],
					reducedMotion: calm.matches
				});
			// Once still, this was the last drawing until something changes.
			if (pace === 'still') last = null;
			else frame = requestAnimationFrame(next);
		}
		wake = () => {
			frame ||= requestAnimationFrame(next);
		};
		wake();
		// The theme is a class on the whole Hub (routes/+layout.svelte).
		const themed = new MutationObserver(() => wake());
		themed.observe(stage.closest('.hub')!, { attributeFilter: ['class'] });
		return () => {
			themed.disconnect();
			cancelAnimationFrame(frame);
			wake = () => {};
		};
	});

	const hearts = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'}`;
</script>

{#snippet side(s: Side)}
	{@const owner = players![s]}
	<div
		class="side"
		class:on={s === shown!.turn && shown!.phase !== 'over'}
		style:--colour={owner.solid}
		role="group"
		aria-label={owner.name}
		aria-current={s === shown!.turn && shown!.phase !== 'over'}
	>
		<Badge {owner} size={56} />
		<b>{owner.name}</b>
		<span class="hearts" role="img" aria-label={hearts(shown!.hearts[s]!)}>
			{#each { length: HEARTS } as _, i (i)}
				<svg viewBox="0 0 24 24" class:lost={i >= shown!.hearts[s]!}>
					<path d="M12 21 4 13a5 5 0 0 1 8-6 5 5 0 0 1 8 6z" />
				</svg>
			{/each}
		</span>
	</div>
{/snippet}

<section
	class="stage"
	aria-label="Family Wars"
	bind:this={stage}
	style:--left={players?.[0].solid}
	style:--right={players?.[1].solid}
>
	<canvas
		bind:this={canvas}
		width={WIDTH}
		height={HEIGHT}
		onpointerdown={press}
		onpointermove={drag}
		onpointerup={lift}
		onpointercancel={cancel}
	></canvas>

	{#if shown && players}
		{@const wind = Math.abs(shown.wind)}
		<div class="top">
			{@render side(0)}
			<div class="middle">
				<div
					class="wind"
					role="img"
					aria-label={wind ? `Wind ${wind} to the ${shown.wind < 0 ? 'left' : 'right'}` : 'No wind'}
				>
					{#if wind}
						Wind {wind}
						<svg viewBox="-100 -17 200 34">
							<g transform="scale({shown.wind < 0 ? -1 : 1} 1)">
								{#each { length: wind } as _, i (i)}
									<path d="M{(i - (wind - 1) / 2) * 28 - 7} -11 l12 11 -12 11" />
								{/each}
							</g>
						</svg>
					{:else}
						No wind
					{/if}
				</div>
				{#if won === null}
					<button class="stop" onclick={end}>End game</button>
				{/if}
			</div>
			{@render side(1)}
		</div>
		<p class="says" role="status">
			{#if says}<span>{says}</span>{/if}
		</p>
		{#if shown.phase === 'aim'}
			<div class="foods" style:--colour={players[shown.turn].solid}>
				<p>{shown.food.about}</p>
				<div role="group" aria-label="What to throw">
					{#each FOODS as food (food.id)}
						<button aria-pressed={food === shown.food} onclick={() => pickFood(food)}>
							<canvas {...PICTURE} {@attach (picture) => drawPicture(picture.getContext('2d')!, food)}></canvas>
							{food.name}
						</button>
					{/each}
				</div>
			</div>
		{:else if won !== null}
			<div class="panel ending">
				<div role="alertdialog" aria-labelledby="won" aria-describedby="how">
					<h2 id="won">{players[won].name} wins!</h2>
					<p id="how">{hearts(shown.hearts[won]!)} left, after {shown.throws} throws between you.</p>
					<button class="go" onclick={start}>Play again</button>
					<button class="plain" onclick={end}>Done</button>
				</div>
			</div>
		{/if}
	{:else}
		<div class="panel">
			<div>
				<h2>Family Wars</h2>
				<p>Pick two players for a food fight.</p>
				<div class="who" role="group" aria-label="Players">
					{#each choices as owner (owner.id)}
						{@const place = chosen.indexOf(owner)}
						<button style:--colour={owner.solid} aria-pressed={place >= 0} onclick={() => pick(owner.id)}>
							<Badge {owner} size={96} />
							<span class="name">{owner.name}</span>
							<small>{['On the left', 'On the right'][place] ?? ''}</small>
						</button>
					{/each}
				</div>
				<button class="go" disabled={chosen.length < 2} onclick={start}>Start</button>
			</div>
		</div>
	{/if}
</section>

<style>
	/* The game's own warm colours, from the prototype, in each theme. */
	.stage {
		--paper: light-dark(#fffaf2, #2c2950);
		--plate: light-dark(#ffd9a8, #1d1b3a);
		--text: light-dark(#3a1d12, #fff1dc);
		--edge: light-dark(#d9ab74, #5a5590);
		position: relative;
		flex: 1;
		min-width: 0;
		border-radius: 28px;
		overflow: hidden;
		color: var(--text);
		font-size: 28px;
		font-weight: 600;
		line-height: 1.3;
	}
	.stage > canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		touch-action: none;
	}
	h2,
	p {
		margin: 0;
	}
	/* A pull can start on these too. */
	.top,
	.says {
		position: absolute;
		pointer-events: none;
	}
	.top {
		inset: 20px 24px auto;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
	}
	.side,
	.wind {
		box-sizing: border-box;
		min-height: 84px;
		padding: 12px 22px;
		border-radius: 22px;
		background: var(--paper);
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.side.on {
		outline: 5px solid var(--colour);
	}
	.side b {
		font-size: 32px;
	}
	.hearts {
		display: flex;
		gap: 4px;
	}
	.hearts svg {
		width: 36px;
		height: 36px;
		fill: #d92b3a;
	}
	.hearts svg.lost {
		fill: none;
		stroke: var(--edge);
		stroke-width: 2;
	}
	.wind {
		min-width: 240px;
		flex-direction: column;
		justify-content: center;
		gap: 0;
		font-size: 24px;
	}
	.wind svg {
		width: 200px;
		height: 34px;
		fill: none;
		stroke: currentColor;
		stroke-width: 6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.says {
		top: 122px;
		left: 0;
		right: 0;
		text-align: center;
		font-size: 36px;
		font-weight: 700;
	}
	.says span {
		display: inline-block;
		padding: 8px 28px;
		border-radius: 20px;
		background: var(--paper);
	}
	button {
		border: none;
		font-size: inherit;
		font-weight: 700;
		line-height: inherit;
	}
	button:focus-visible {
		outline: 5px solid var(--text);
		outline-offset: 4px;
	}
	.middle {
		position: relative;
	}
	/* Beside the wind, which stays where it is when this goes. */
	.stop {
		position: absolute;
		left: calc(100% + 52px);
		top: 4px;
		white-space: nowrap;
		pointer-events: auto;
		height: 76px;
		padding: 0 32px;
		border-radius: 38px;
		background: var(--paper);
		font-size: 26px;
	}
	.foods {
		position: absolute;
		left: 50%;
		translate: -50%;
		bottom: 14px;
		padding: 10px 14px 12px;
		border-radius: 26px;
		background: var(--paper);
		text-align: center;
		font-size: 24px;
	}
	.foods div {
		display: flex;
		gap: 10px;
		margin-top: 6px;
	}
	.foods button {
		width: 136px;
		height: 104px;
		box-sizing: border-box;
		padding: 0;
		border: 5px solid transparent;
		border-radius: 18px;
		background: var(--plate);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		font-size: 21px;
		white-space: nowrap;
	}
	.foods button[aria-pressed='true'] {
		border-color: var(--colour);
	}
	.foods canvas {
		width: 80px;
		height: 56px;
	}
	.panel {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: light-dark(#fff3dfd9, #14122bd9);
	}
	.panel > div {
		padding: 36px 44px;
		border-radius: 28px;
		background: var(--paper);
		text-align: center;
	}
	.panel.ending {
		background: none;
	}
	.panel.ending > div {
		box-shadow: 0 12px 40px #0004;
	}
	h2 {
		font-size: 56px;
		line-height: 1.1;
	}
	.panel p {
		margin: 8px 0 24px;
	}
	.who {
		display: flex;
		justify-content: center;
		gap: 18px;
		margin-bottom: 28px;
	}
	.who button {
		width: 210px;
		height: 220px;
		box-sizing: border-box;
		padding: 0 8px;
		border: 5px solid transparent;
		border-radius: 24px;
		background: var(--plate);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		font-size: 34px;
	}
	.who button[aria-pressed='true'] {
		border-color: var(--colour);
	}
	.who .name {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.who small {
		height: 28px;
		font-size: 22px;
	}
	.go,
	.plain {
		height: 104px;
		border-radius: 52px;
	}
	.go {
		padding: 0 64px;
		background: #167a3a;
		color: #fff;
		font-size: 40px;
	}
	.go:disabled {
		background: var(--edge);
		color: var(--paper);
	}
	.plain {
		padding: 0 48px;
		border: 3px solid var(--edge);
		background: none;
		font-size: 36px;
	}
</style>
