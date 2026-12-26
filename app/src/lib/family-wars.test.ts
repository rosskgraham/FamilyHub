import { describe, expect, it } from 'vitest';
import {
	aimDots,
	arrowAt,
	hand,
	HEARTS,
	HEIGHT,
	letGo,
	MAX_PULL,
	MAX_WIND,
	MIN_PULL,
	newGame,
	pose,
	step,
	STEP,
	throwOf,
	WIDTH,
	winner,
	type Game,
	type Pull,
	type Random,
	type Side
} from './family-wars.ts';

/** Random numbers that are the same every run (mulberry32). */
function seeded(seed: number): Random {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}

/** A game on flat ground, with no wind, and the player on the left to throw. */
function flat(): Game {
	const game = newGame(() => 0.5);
	game.ground.fill(600);
	for (const f of game.fighters) f.y = 600;
	game.turn = 0;
	game.wind = 0;
	return game;
}

/** A pull that throws towards the other player, at an angle above level in degrees. */
function pullUp(turn: Side, degrees: number, length: number): Pull {
	const angle = (degrees * Math.PI) / 180;
	const from = { x: 900, y: 300 };
	const back = turn === 0 ? -1 : 1;
	return { from, to: { x: from.x + back * Math.cos(angle) * length, y: from.y + Math.sin(angle) * length } };
}

/** Steps on while the game is in a phase, up to a minute. */
function whileIn(game: Game, phase: Game['phase'], random: Random = () => 0.5, each = () => {}) {
	for (let i = 0; i < 60 / STEP && game.phase === phase; i++) {
		step(game, random);
		each();
	}
	expect(game.phase).not.toBe(phase);
}

/** Throws, and waits for it to land. */
function throwAndLand(game: Game, pull: Pull) {
	letGo(game, pull);
	expect(game.phase).toBe('fly');
	whileIn(game, 'fly');
}

/** Puts a pie in the air, just above a point and falling onto it. */
function dropAt(game: Game, x: number, y: number) {
	game.phase = 'fly';
	game.pie = { x, y: y - 1, vx: 0, vy: 200, spin: 0 };
	step(game, () => 0.5);
}

/** The first pull found that hits the other player, or null. Tried on a copy, so the game stays as it was. */
function pullThatHits(game: Game): Pull | null {
	const { fighters, ground } = game;
	for (let degrees = 45; degrees < 90; degrees += 3) {
		for (let length = MAX_PULL; length > 100; length -= 5) {
			const pull = pullUp(game.turn, degrees, length);
			const copy: Game = {
				...game,
				fighters: [
					{ ...fighters[0], splats: [] },
					{ ...fighters[1], splats: [] }
				],
				ground: [...ground],
				bits: []
			};
			letGo(copy, pull);
			while (copy.phase === 'fly') step(copy, () => 0.5);
			if (copy.landing === 'hit') return pull;
		}
	}
	return null;
}

describe('newGame', () => {
	it('gives each player three hearts, on opposite sides, standing on the cake', () => {
		const game = newGame(seeded(1));
		expect(game.fighters.map((f) => f.hearts)).toEqual([HEARTS, HEARTS]);
		expect(game.fighters.map((f) => f.dir)).toEqual([1, -1]);
		for (const f of game.fighters) expect(game.ground[Math.round(f.x)]).toBeCloseTo(f.y, 5);
	});

	it('makes a new landscape each game, and picks at random who throws first', () => {
		const random = seeded(2);
		const games = Array.from({ length: 40 }, () => newGame(random));
		expect(new Set(games.map((g) => g.ground.join())).size).toBe(40);
		expect(new Set(games.map((g) => g.turn))).toEqual(new Set([0, 1]));
	});

	it('is the same again from the same random numbers', () => {
		expect(newGame(seeded(3))).toEqual(newGame(seeded(3)));
	});
});

describe('a throw', () => {
	it('goes the opposite way to the pull', () => {
		const thrown = throwOf({ from: { x: 500, y: 300 }, to: { x: 400, y: 400 } })!;
		expect(thrown.vx).toBeGreaterThan(0);
		expect(thrown.vy).toBeCloseTo(-thrown.vx);
	});

	it('is harder the further the pull, up to the limit', () => {
		const speed = (length: number) => {
			const { vx, vy } = throwOf(pullUp(0, 45, length))!;
			return Math.hypot(vx, vy);
		};
		expect(speed(200)).toBeGreaterThan(speed(100));
		expect(speed(MAX_PULL)).toBeGreaterThan(speed(200));
		expect(speed(MAX_PULL * 2)).toBeCloseTo(speed(MAX_PULL));
	});

	it('doesn’t happen for a very short pull, which keeps the turn', () => {
		const game = flat();
		letGo(game, pullUp(0, 45, MIN_PULL - 1));
		expect(game).toMatchObject({ phase: 'aim', turn: 0, throws: 0, pie: null });
		expect(aimDots(game, pullUp(0, 45, MIN_PULL - 1))).toEqual([]);
		letGo(game, pullUp(0, 45, MIN_PULL + 1));
		expect(game).toMatchObject({ phase: 'fly', throws: 1 });
	});

	it('goes where the dots showed, in any wind', () => {
		for (const wind of [-MAX_WIND, 0, 3]) {
			const game = flat();
			game.wind = wind;
			const pull = pullUp(0, 50, 220);
			const dots = aimDots(game, pull);
			expect(dots).toHaveLength(7);
			letGo(game, pull);
			for (const dot of dots) {
				for (let i = 0; i < 6; i++) step(game, () => 0.5);
				expect(game.pie).toMatchObject(dot);
			}
		}
	});
});

describe('the wind', () => {
	it('pushes the pie the way it points', () => {
		const landsAt = (wind: number) => {
			const game = flat();
			game.wind = wind;
			letGo(game, pullUp(0, 60, 180));
			let x = 0;
			whileIn(game, 'fly', undefined, () => (x = game.pie?.x ?? x));
			return x;
		};
		expect(landsAt(4)).toBeGreaterThan(landsAt(0) + 50);
		expect(landsAt(-4)).toBeLessThan(landsAt(0) - 50);
	});

	it('is new for each throw, a whole number up to the strongest either way', () => {
		const random = seeded(4);
		const game = flat();
		const winds: number[] = [];
		for (let i = 0; i < 200; i++) {
			game.phase = 'rest';
			game.rest = 0;
			step(game, random);
			winds.push(game.wind);
		}
		expect([...new Set(winds)].sort((a, b) => a - b)).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
	});
});

describe('where a pie lands', () => {
	it('takes one heart for a hit', () => {
		const game = flat();
		const foe = game.fighters[1];
		dropAt(game, foe.x, foe.y - 60);
		expect(game.landing).toBe('hit');
		expect(game.fighters.map((f) => f.hearts)).toEqual([3, 2]);
	});

	it('takes one heart for landing close by, and leaves the cake whole', () => {
		const game = flat();
		dropAt(game, game.fighters[1].x - 85, 600);
		expect(game.landing).toBe('hit');
		expect(game.fighters.map((f) => f.hearts)).toEqual([3, 2]);
		expect(Math.max(...game.ground)).toBe(600);
	});

	it('takes a bite out of the cake for a miss, and no heart', () => {
		const game = flat();
		dropAt(game, 900, 600);
		expect(game.landing).toBe('miss');
		expect(game.fighters.map((f) => f.hearts)).toEqual([3, 3]);
		expect(game.ground[900]).toBeGreaterThan(640);
		expect(game.ground[700]).toBe(600);
	});

	it('drops a player whose ground goes', () => {
		const game = flat();
		const foe = game.fighters[1];
		// One bite beside them, then another in it that reaches under their feet.
		for (const away of [95, 60]) {
			dropAt(game, foe.x - away, game.ground[foe.x - away]!);
			expect(game.landing).toBe('miss');
		}
		const floor = game.ground[foe.x]!;
		expect(floor).toBeGreaterThan(640);
		step(game, () => 0.5);
		expect(foe.y).toBeGreaterThan(600);
		expect(foe.y).toBeLessThan(floor);
		for (let i = 0; i < 60; i++) step(game, () => 0.5);
		expect(foe.y).toBe(floor);
	});

	it('never bites through the bottom of the cake', () => {
		const game = flat();
		for (let i = 0; i < 20; i++) dropAt(game, 900, game.ground[900]!);
		expect(Math.max(...game.ground)).toBeLessThan(HEIGHT);
	});

	it('never costs the thrower a heart, even on their own head', () => {
		for (const turn of [0, 1] as Side[]) {
			const game = flat();
			game.turn = turn;
			const me = game.fighters[turn];
			dropAt(game, me.x, me.y);
			expect(game.landing).toBe('miss');
			expect(game.fighters.map((f) => f.hearts)).toEqual([3, 3]);
		}
	});
});

describe('leaving the screen', () => {
	it.each([
		['left', { x: -390, y: 300, vx: -1400, vy: 0 }],
		['right', { x: WIDTH + 390, y: 300, vx: 1400, vy: 0 }],
		['bottom', { x: -100, y: HEIGHT + 35, vx: 0, vy: 900 }]
	])('ends the turn off the %s', (_, pie) => {
		const game = flat();
		game.phase = 'fly';
		game.pie = { ...pie, spin: 0 };
		// At once, not once it's fallen a long way out of sight.
		for (let i = 0; i < 2; i++) step(game, () => 0.5);
		expect(game.landing).toBe('off');
		expect(game.fighters.map((f) => f.hearts)).toEqual([3, 3]);
		whileIn(game, 'rest');
		expect(game).toMatchObject({ phase: 'aim', turn: 1 });
	});

	it('off the top still comes down, with an arrow over where it is', () => {
		const game = flat();
		letGo(game, pullUp(0, 80, MAX_PULL));
		const arrows: number[] = [];
		whileIn(game, 'fly', undefined, () => {
			const arrow = arrowAt(game.pie);
			expect(arrow !== null).toBe(!!game.pie && game.pie.y < -20);
			if (arrow === null) return;
			expect(arrow).toBe(game.pie!.x);
			arrows.push(arrow);
		});
		expect(arrows.length).toBeGreaterThan(60);
		expect(game.landing).toBe('miss');
	});

	it('keeps the arrow on the screen when the pie is off the side too', () => {
		expect(arrowAt({ x: -200, y: -100, vx: 0, vy: 0, spin: 0 })).toBe(30);
		expect(arrowAt({ x: WIDTH + 200, y: -100, vx: 0, vy: 0, spin: 0 })).toBe(WIDTH - 30);
		expect(arrowAt(null)).toBeNull();
	});
});

describe('the turns', () => {
	it('pass after a hit and after a miss', () => {
		const game = flat();
		throwAndLand(game, pullUp(0, 45, 100));
		expect(game.landing).toBe('miss');
		whileIn(game, 'rest');
		expect(game).toMatchObject({ phase: 'aim', turn: 1 });
		throwAndLand(game, pullThatHits(game)!);
		expect(game.landing).toBe('hit');
		whileIn(game, 'rest');
		expect(game).toMatchObject({ phase: 'aim', turn: 0 });
	});

	it('end when a player loses their third heart, and the other wins', () => {
		const game = flat();
		for (let hit = 1; hit <= HEARTS; hit++) {
			expect(winner(game)).toBeNull();
			game.turn = 1;
			throwAndLand(game, pullThatHits(game)!);
			whileIn(game, 'rest');
		}
		expect(game.phase).toBe('over');
		expect(winner(game)).toBe(1);
		letGo(game, pullUp(0, 45, 200));
		expect(game.phase).toBe('over');
	});
});

it('each player can reach the other from where they start, whatever the landscape and wind', () => {
	const random = seeded(5);
	for (let i = 0; i < 150; i++) {
		const game = newGame(random);
		for (const turn of [0, 1] as Side[]) {
			for (let wind = -MAX_WIND; wind <= MAX_WIND; wind++) {
				const found = pullThatHits({ ...game, turn, wind });
				expect(found, `game ${i}, player ${turn}, wind ${wind}`).not.toBeNull();
			}
		}
	}
}, 60_000);

describe('pose', () => {
	const hit = { ...flat().fighters[0], hop: 0.5 };

	it('hops when hit or winning, and bobs', () => {
		expect(pose(hit, 1, false, false).up).toBeCloseTo(34);
		expect(pose({ ...hit, hop: 0 }, 1, true, false).up).toBeGreaterThan(0);
		expect(pose(hit, 1, false, false).bob).not.toBe(pose(hit, 1.5, false, false).bob);
	});

	it('is still with reduced motion', () => {
		for (const time of [0, 0.05, 1, 1.5]) expect(pose(hit, time, true, true)).toEqual({ up: 0, bob: 0, blink: false });
	});
});

it('a pie leaves the hand of whoever’s turn it is', () => {
	const game = flat();
	for (const turn of [0, 1] as Side[]) {
		game.turn = turn;
		game.phase = 'aim';
		letGo(game, pullUp(turn, 45, 200));
		expect(game.pie).toMatchObject(hand(game.fighters[turn]));
		expect(Math.sign(game.pie!.vx)).toBe(game.fighters[turn].dir);
	}
});
