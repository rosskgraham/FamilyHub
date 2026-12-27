import { beforeAll, describe, expect, it, vi } from 'vitest';
import { newPacer, newScenery, paceOf } from './family-wars-scene.ts';
import { hand, letGo, newGame, pose, settled, step, STEP, type Game, type Pull } from './family-wars.ts';

const HALF = () => 0.5;
const PULL: Pull = { from: { x: 900, y: 300 }, to: { x: 1000, y: 400 } };

/** Steps on for so many seconds. */
function run(game: Game, seconds: number) {
	for (let i = 0; i < Math.round(seconds / STEP); i++) step(game, HALF);
}

/** A game that's just been won, by the player on the left. */
function won(): Game {
	const game = newGame(HALF);
	run(game, 1);
	game.fighters[1].hearts = 0;
	game.phase = 'rest';
	step(game, HALF);
	expect(game.phase).toBe('over');
	return game;
}

describe('when it draws', () => {
	it('is slower while a player thinks, though they still bob and blink and the clouds drift', () => {
		const game = newGame(HALF);
		game.wind = 3;
		expect(paceOf(game, null, false)).toBe('slow');
		const poses = new Set<number>();
		let blinked = false;
		for (let i = 0; i < 5 / STEP; i++) {
			step(game, HALF);
			const { bob, blink } = pose(game.fighters[0], game.time, false, false);
			poses.add(bob);
			blinked ||= blink;
			expect(paceOf(game, null, false)).toBe('slow');
		}
		expect(poses.size).toBeGreaterThan(100);
		expect(blinked).toBe(true);
		expect(game.drift).toBeGreaterThan(0);
	});

	it('is full while someone pulls, or a pie, custard or a player is moving', () => {
		const game = newGame(HALF);
		expect(paceOf(game, PULL, false)).toBe('full');
		letGo(game, PULL);
		expect(paceOf(game, null, false)).toBe('full');

		const custard = newGame(HALF);
		custard.bits.push({ x: 0, y: 0, vx: 0, vy: 0, r: 5, left: 1, colour: '#fff' });
		expect(paceOf(custard, null, false)).toBe('full');
		run(custard, 1.1);
		expect(paceOf(custard, null, false)).toBe('slow');

		const hopping = newGame(HALF);
		hopping.fighters[1].hop = 1;
		expect(paceOf(hopping, null, false)).toBe('full');
		run(hopping, 1);
		expect(paceOf(hopping, null, false)).toBe('slow');

		const dropping = newGame(HALF);
		dropping.ground = dropping.ground.map((y) => y + 50);
		expect(paceOf(dropping, null, false)).toBe('full');
		run(dropping, 1);
		expect(paceOf(dropping, null, false)).toBe('slow');
	});

	it('stops while choosing players and while paused, whatever is moving', () => {
		expect(paceOf(null, null, false)).toBe('still');
		const game = newGame(HALF);
		letGo(game, PULL);
		expect(paceOf(game, null, true)).toBe('still');
	});

	it('stops within 10 seconds of the end, as the winner lands from a jump', () => {
		const game = won();
		run(game, 9);
		expect(paceOf(game, null, false)).toBe('full');
		let up = 0;
		while (!settled(game)) {
			up = pose(game.fighters[0], game.time, true, false).up;
			step(game, HALF);
		}
		expect(up).toBeLessThan(2);
		expect(game.time - game.ended!).toBeLessThanOrEqual(10);
		expect(paceOf(game, null, false)).toBe('still');
	});

	it('draws at most 30 times a second when slow, on a screen of any speed, and on every refresh when full', () => {
		for (const hertz of [30, 50, 60, 75, 144]) {
			const drawsAt = newPacer();
			// Refreshes come a little early or late.
			const refreshes = Array.from({ length: hertz * 10 }, (_, i) => 5000 + (i * 1000) / hertz + (i % 3) * 0.2);
			const slow = refreshes.filter((now) => drawsAt('slow', now)).length;
			expect(slow, `${hertz} Hz`).toBeLessThanOrEqual(301);
			expect(slow, `${hertz} Hz`).toBeGreaterThan(hertz === 50 ? 240 : 285);
			expect(refreshes.every((now) => drawsAt('full', now + 10_000))).toBe(true);
			expect(drawsAt('still', 20_000)).toBe(true);
		}
	});
});

describe('the scenery', () => {
	beforeAll(() => {
		vi.stubGlobal(
			'Path2D',
			class {
				moveTo() {}
				lineTo() {}
				closePath() {}
			}
		);
		return () => vi.unstubAllGlobals();
	});

	/** The scenery on canvases that only count what's drawn on them: the sky's, then the hills and cake's. */
	function counted() {
		const drawn: number[] = [];
		const show = newScenery(() => {
			const i = drawn.push(0) - 1;
			return new Proxy({} as CanvasRenderingContext2D, {
				get: (_, name) => () => {
					if (name === 'fill' || name === 'fillRect') drawn[i]!++;
					return { addColorStop() {} };
				},
				set: () => true
			});
		});
		/** Which of the two are drawn again to show this. */
		return (dark: boolean, game: Game | null) => {
			drawn.fill(0);
			show(dark, game?.ground ?? null);
			return drawn.map((n) => n > 0);
		};
	}

	const NEITHER = [false, false];
	const CAKE = [false, true];
	const BOTH = [true, true];

	it('is drawn again only for a new game, a bite or a change of theme', () => {
		const redrawn = counted();
		expect(redrawn(false, null)).toEqual(BOTH);
		expect(redrawn(false, null)).toEqual(NEITHER);

		const game = newGame(HALF);
		expect(redrawn(false, game)).toEqual(CAKE);
		run(game, 5);
		expect(redrawn(false, game)).toEqual(NEITHER);
		expect(redrawn(true, game)).toEqual(BOTH);
		expect(redrawn(true, game)).toEqual(NEITHER);
		expect(redrawn(true, newGame(HALF))).toEqual(CAKE);
	});

	it('shows a bite straight away, and nothing for a hit or a pie off the side', () => {
		const redrawn = counted();
		/** Drops a pie at a place, and says what's drawn again at each step of its fall. */
		const drop = (x: number, y: number) => {
			const game = newGame(HALF);
			game.turn = 0;
			letGo(game, PULL);
			game.pie = { x, y, vx: 0, vy: 0, spin: 0 };
			redrawn(false, game);
			const steps = [NEITHER];
			while (game.phase === 'fly') {
				steps.push(redrawn(false, game));
				step(game, HALF);
			}
			expect(steps.every((s) => s.join() === NEITHER.join())).toBe(true);
			return { landing: game.landing, then: redrawn(false, game), after: redrawn(false, game) };
		};
		expect(drop(900, 200)).toEqual({ landing: 'miss', then: CAKE, after: NEITHER });
		const foe = hand(newGame(HALF).fighters[1]);
		expect(drop(foe.x, foe.y - 200)).toEqual({ landing: 'hit', then: NEITHER, after: NEITHER });
		expect(drop(-500, 200)).toEqual({ landing: 'off', then: NEITHER, after: NEITHER });
	});
});
