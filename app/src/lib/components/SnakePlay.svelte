<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { ringingAlarms } from '#lib/alarms.ts';
	import { clock } from '#lib/clock.svelte.ts';
	import { GAMES } from '#lib/games.ts';
	import { guestOwner } from '#lib/guest-game.ts';
	import type { Owner } from '#lib/household.ts';
	import { draw, HEIGHT, newBoard, WIDTH } from '#lib/snake-scene.ts';
	import { advance, carryOn, hold, newGame, swiped, turn, verdict, type SnakeGame } from '#lib/snake.ts';
	import { ringing } from '#lib/timers.ts';
	import Badge from './Badge.svelte';

	// Snake (AB#203): choosing a player, the game, and its ending. The game is all on this page. A Member's score is sent
	// to the Hub when a game ends, or when the page is left partway.
	let { members, bests: sent }: { members: Owner[]; bests: Record<string, number> } = $props();

	// The prototype is 764 high and the Hub's main area 744, so it's all drawn a little smaller, evenly.
	const AREA = 744;
	const SCALE = AREA / HEIGHT;
	const ACROSS = Math.floor(WIDTH * SCALE);

	/** Everyone's best scores today, as the Hub last sent them: after each game, and each minute with the page's data. */
	let bests = $derived(sent);
	const choices = $derived([...members, guestOwner]);
	let picked = $state<string | null>(null);

	/** A game, whose it is, everyone's bests before it, and how much of its score the Hub has. */
	interface Playing {
		game: SnakeGame;
		owner: Owner;
		/** Null for a Guest, whose score isn't kept. */
		member: string | null;
		before: Record<string, number>;
		/** By the page's own clock, in milliseconds. */
		startedAt: number;
		kept: number;
	}

	// The game moves on many times a second, so it isn't reactive. What's shown over the canvas changes only when one of
	// these does.
	let playing = $state.raw<Playing | null>(null);
	let shown = $state.raw({ phase: 'count' as SnakeGame['phase'], count: 0, score: 0 });
	function show({ phase, count, score }: SnakeGame) {
		const next = { phase, count: Math.ceil(count), score };
		if (next.phase !== shown.phase || next.count !== shown.count || next.score !== shown.score) shown = next;
	}
	/** Whether the ending shows, a moment after the snake runs into itself. */
	let ended = $state(false);
	/** Whether the ending's score couldn't be saved. */
	let unsaved = $state(false);

	const best = $derived(Math.max(0, ...Object.values(playing?.before ?? {})));
	const toBeat = $derived.by(() => {
		if (!playing || shown.score > best) return shown.score ? 'Best today!' : '';
		const { before } = playing;
		const leaders = members.filter(({ id }) => before[id] === best).map(({ name }) => name);
		return best ? `Best today: ${leaders.join(' and ')}, ${best}` : '';
	});
	/** Everyone's best today with this game's score, the highest first. */
	const today = $derived.by(() => {
		if (!playing) return [];
		const { before, member } = playing;
		return members
			.map((owner) => ({ owner, score: Math.max(before[owner.id] ?? 0, owner.id === member ? shown.score : 0) }))
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score);
	});

	function start() {
		const owner = playing?.owner ?? choices.find(({ id }) => id === picked);
		if (!owner) return;
		// Again, in case it couldn't be saved before.
		void keep();
		finger = null;
		ended = unsaved = false;
		const game = newGame(Math.random);
		const member = owner === guestOwner ? null : owner.id;
		playing = { game, owner, member, before: bests, startedAt: performance.now(), kept: 0 };
		show(game);
	}

	/** Back to choosing a player. The score so far counts. */
	function end() {
		void keep();
		playing = null;
		picked = null;
	}

	/** Sends the score so far, unless the Hub has it, there's none, or it's a Guest's. Says once it's sent. */
	async function keep(): Promise<void> {
		const from = playing;
		if (!from?.member || from.game.score <= from.kept) return;
		const { score } = from.game;
		const had = from.kept;
		from.kept = score;
		try {
			const response = await fetch('/api/games/snake', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ member: from.member, score, ms: performance.now() - from.startedAt }),
				// So it still arrives if the page is closing.
				keepalive: true
			});
			if (!response.ok) throw new Error(`The score wasn't kept: ${response.status}`);
			bests = (await response.json()).bests;
		} catch {
			from.kept = had;
			if (playing === from) unsaved = true;
		}
	}

	beforeNavigate(({ willUnload, complete }) => {
		if (!playing?.member || playing.game.score <= playing.kept) return;
		const sending = keep();
		// The next page may have loaded before the score was kept, so it's loaded again.
		if (!willUnload)
			void Promise.all([sending, complete]).then(
				() => invalidateAll(),
				() => {}
			);
	});

	function pause() {
		if (!playing) return;
		hold(playing.game);
		show(playing.game);
	}
	function resume() {
		if (!playing) return;
		finger = null;
		carryOn(playing.game);
		show(playing.game);
	}

	// A timer or alarm ringing covers the screen, so the game waits, and counts down again once it's stopped. A game
	// paused by hand stays paused.
	const interrupted = $derived(
		ringing(page.data.timers, clock.now).length > 0 || ringingAlarms(page.data.alarms, clock.now).length > 0
	);
	let waiting = $state(false);
	$effect(() => {
		if (interrupted && (shown.phase === 'count' || shown.phase === 'run')) {
			waiting = true;
			pause();
		} else if (!interrupted && waiting) {
			waiting = false;
			resume();
		}
	});

	// Long enough to see what happened.
	const ENDING_AFTER_MS = 700;
	$effect(() => {
		if (!playing || shown.phase !== 'over') return;
		const timer = setTimeout(() => (ended = true), ENDING_AFTER_MS);
		return () => clearTimeout(timer);
	});

	let stage: HTMLElement;
	let canvas: HTMLCanvasElement;

	/** Where a touch is, in the prototype's pixels, whatever size the Hub is drawn at. */
	function at(event: PointerEvent): [number, number] {
		const size = (stage.getBoundingClientRect().height / AREA) * SCALE;
		return [event.clientX / size, event.clientY / size];
	}
	/** The finger that's steering, and where it last turned the snake. Any other is ignored. */
	let finger: { id: number; from: [number, number] } | null = null;
	function press(event: PointerEvent) {
		if (!playing || finger || (event.target as Element).closest('button')) return;
		// So a slide off the game still steers.
		stage.setPointerCapture(event.pointerId);
		finger = { id: event.pointerId, from: at(event) };
	}
	// It turns as soon as the finger has gone far enough, then measures again from there, so one slide makes many turns.
	function slide(event: PointerEvent) {
		if (!playing || event.pointerId !== finger?.id) return;
		const [x, y] = at(event);
		const way = swiped(x - finger.from[0], y - finger.from[1]);
		if (!way) return;
		turn(playing.game, way);
		finger.from = [x, y];
	}
	function lift(event: PointerEvent) {
		if (event.pointerId === finger?.id) finger = null;
	}

	// Nothing is drawn while nothing moves, so a change to what's shown sets the drawing going again.
	let wake = () => {};
	$effect(() => {
		void [playing, shown.phase];
		wake();
	});

	onMount(() => {
		const context = canvas.getContext('2d')!;
		context.scale(SCALE, SCALE);
		// The same size as the canvas it's copied to.
		const board = newBoard(() => {
			const blank = document.createElement('canvas');
			blank.width = ACROSS;
			blank.height = AREA;
			const drawing = blank.getContext('2d')!;
			drawing.scale(SCALE, SCALE);
			return drawing;
		});
		// Kept up to date by the browser, so a change of theme shows at once.
		const style = getComputedStyle(stage);
		let last: number | null = null;
		let frame = 0;
		function next(now: number) {
			frame = 0;
			const game = playing?.game ?? null;
			if (game) {
				// After a long gap, such as a busy moment, the game carries on rather than catching up.
				advance(game, Math.min(0.1, (now - (last ?? now)) / 1000), Math.random);
				if (game.phase === 'over') void keep();
				show(game);
			}
			last = now;
			draw(context, board, game, {
				dark: style.colorScheme === 'dark',
				colour: style.getPropertyValue('--player')
			});
			// Once still, this was the last drawing until something changes.
			if (game?.phase === 'count' || game?.phase === 'run') frame = requestAnimationFrame(next);
			else last = null;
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
</script>

<section
	class="stage"
	aria-label="Snake"
	bind:this={stage}
	style:--player={playing?.owner.solid}
	onpointerdown={press}
	onpointermove={slide}
	onpointerup={lift}
	onpointercancel={lift}
>
	<canvas bind:this={canvas} width={ACROSS} height={AREA}></canvas>

	<div class="area" style:width="{WIDTH}px" style:height="{HEIGHT}px" style:--scale={SCALE}>
		{#if playing}
			<div class="top">
				<Badge owner={playing.owner} size={60} />
				<b>{playing.owner.name}</b>
				<span class="score" role="img" aria-label="Score {shown.score}">{shown.score}</span>
				<span class="best">{toBeat}</span>
				<button onclick={pause}>Pause</button>
				<button onclick={end}>End game</button>
			</div>
			{#if shown.phase === 'count'}
				<div class="count" role="status">{shown.count}</div>
			{:else if shown.phase === 'held' && !waiting}
				<div class="panel">
					<div>
						<h2>Paused</h2>
						<p>It counts down before it starts again.</p>
						<button class="go" onclick={resume}>Carry on</button>
					</div>
				</div>
			{:else if ended}
				<div class="panel">
					<div role="alertdialog" aria-labelledby="got" aria-describedby="why">
						<h2 id="got">{playing.owner.name} scored {shown.score}</h2>
						<p id="why">
							{unsaved ? 'The Hub couldn’t save that score.' : verdict(shown.score, playing.member, playing.before)}
						</p>
						<ol aria-label="Best today">
							{#each today as { owner, score } (owner.id)}
								<li class:top-score={score === today[0]!.score}>
									<Badge {owner} size={48} />
									{owner.name}
									{score}
								</li>
							{/each}
						</ol>
						<button class="go" onclick={start}>Play again</button>
						<button class="plain" onclick={end}>Done</button>
					</div>
				</div>
			{/if}
		{:else}
			<div class="panel">
				<div>
					<h2>{GAMES.snake.name}</h2>
					<p>{GAMES.snake.about}</p>
					<div class="who" role="group" aria-label="Player">
						{#each choices as owner (owner.id)}
							<button
								style:--colour={owner.solid}
								aria-pressed={picked === owner.id}
								onclick={() => (picked = owner.id)}
							>
								<Badge {owner} size={84} />
								<span class="name">{owner.name}</span>
								<small>
									{#if owner === guestOwner}
										Just for fun
									{:else if bests[owner.id]}
										Best today {bests[owner.id]}
									{:else}
										Not played yet
									{/if}
								</small>
							</button>
						{/each}
					</div>
					<button class="go" disabled={picked === null} onclick={start}>Start</button>
				</div>
			</div>
		{/if}
	</div>
</section>

<style>
	/* The game's own warm colours, from the prototype, in each theme. */
	.stage {
		--paper: light-dark(#fffaf2, #26325a);
		--plate: light-dark(#ffe6cf, #1a2448);
		--text: light-dark(#33201a, #f3eddf);
		--edge: light-dark(#c98e6c, #6272a8);
		--go: #167a3a;
		position: relative;
		flex: 1;
		min-width: 0;
		border-radius: 28px;
		overflow: hidden;
		background: light-dark(#f6c9b0, #17213f);
		color: var(--text);
		font-size: 28px;
		font-weight: 600;
		line-height: 1.3;
		touch-action: none;
		user-select: none;
	}
	canvas,
	.area {
		position: absolute;
		top: 0;
		left: 24px;
	}
	.area {
		transform: scale(var(--scale));
		transform-origin: 0 0;
	}
	h2,
	p,
	ol {
		margin: 0;
	}
	.top {
		position: absolute;
		inset: 0 28px auto;
		height: 92px;
		display: flex;
		align-items: center;
		gap: 20px;
	}
	.top b {
		font-size: 36px;
	}
	.score {
		margin-left: 16px;
		font-size: 52px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.best {
		flex: 1;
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
	.top button {
		height: 72px;
		padding: 0 32px;
		border-radius: 36px;
		background: var(--paper);
		color: var(--text);
		font-size: 26px;
	}
	.count {
		position: absolute;
		inset: 92px 0 0;
		display: grid;
		place-items: center;
		font-size: 260px;
		font-weight: 800;
		pointer-events: none;
	}
	.panel {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		pointer-events: none;
	}
	.panel > div {
		padding: 32px 44px;
		border-radius: 28px;
		background: var(--paper);
		text-align: center;
		box-shadow: 0 12px 40px #0003;
		pointer-events: auto;
	}
	h2 {
		font-size: 56px;
		font-weight: 800;
		line-height: 1.1;
	}
	.panel p {
		margin: 8px 0 22px;
	}
	.who {
		display: flex;
		justify-content: center;
		gap: 16px;
		margin-bottom: 22px;
	}
	.who button {
		width: 190px;
		height: 216px;
		box-sizing: border-box;
		padding: 0 6px;
		border: 5px solid transparent;
		border-radius: 24px;
		background: var(--plate);
		color: var(--text);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		font-size: 30px;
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
	ol {
		padding: 0;
		margin-bottom: 24px;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 14px;
	}
	li {
		padding: 10px 18px 10px 10px;
		border-radius: 34px;
		background: var(--plate);
		display: flex;
		align-items: center;
		gap: 12px;
	}
	li.top-score {
		outline: 4px solid var(--go);
	}
	.go,
	.plain {
		height: 104px;
		border-radius: 52px;
	}
	.go {
		padding: 0 64px;
		background: var(--go);
		color: #fff;
		font-size: 40px;
	}
	.go:disabled {
		background: var(--edge);
	}
	.plain {
		padding: 0 48px;
		border: 3px solid var(--edge);
		background: none;
		color: var(--text);
		font-size: 36px;
	}
</style>
