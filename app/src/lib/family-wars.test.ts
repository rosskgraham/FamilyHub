import { describe, expect, it } from 'vitest';
import {
	aimDots,
	arrowAt,
	choose,
	FOODS,
	foodOf,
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
	type Food,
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
function pullThatHits(game: Game, lowest = 45, highest = 90, shortest = 100): Pull | null {
	const { fighters } = game;
	for (let degrees = lowest; degrees < highest; degrees += 3) {
		for (let length = MAX_PULL; length > shortest; length -= 5) {
			const pull = pullUp(game.turn, degrees, length);
			const copy: Game = {
				...game,
				fighters: [
					{ ...fighters[0], splats: [] },
					{ ...fighters[1], splats: [] }
				],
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

/** The foods' numbers in the prototype (its FOODS list), in the same order. */
const PROTOTYPE = [
	{ id: 'pie', v: 1, g: 1, w: 1, body: 72, near: 110, bite: 62, c: ['#fff6d6', '#f2c14e'] },
	{ id: 'sprout', v: 1.3, g: 1, w: 0.3, body: 76, near: 0, bite: 26, c: ['#6fae3c', '#a9d36f'] },
	{ id: 'jelly', v: 0.95, g: 1, w: 1, body: 62, near: 66, bite: 46, c: ['#e5355f', '#ff8fa8'] },
	{ id: 'melon', v: 0.96, g: 1.15, w: 0.3, body: 70, near: 84, bite: 125, c: ['#e8414e', '#2f8f46'] },
	{ id: 'pizza', v: 0.8, g: 0.36, w: 2.4, body: 74, near: 94, bite: 34, c: ['#f3b63f', '#c9382b'] }
] as const;
const foodCalled = (id: Food['id']) => FOODS.find((food) => food.id === id)!;

/** A game on flat ground, with the player on the left about to throw a food. */
function flatWith(id: Food['id']): Game {
	const game = flat();
	choose(game, foodCalled(id));
	return game;
}

describe('choosing a food', () => {
	it('is for the player whose turn it is, only while they take aim', () => {
		const game = flat();
		expect(game.foods.map((f) => f.id)).toEqual(['pie', 'pie']);
		choose(game, foodCalled('melon'));
		expect(game).toMatchObject({ phase: 'aim', turn: 0, throws: 0 });
		expect(game.foods.map((f) => f.id)).toEqual(['melon', 'pie']);
		letGo(game, pullUp(0, 45, 200));
		choose(game, foodCalled('jelly'));
		whileIn(game, 'fly');
		choose(game, foodCalled('jelly'));
		expect(game.foods.map((f) => f.id)).toEqual(['melon', 'pie']);
	});

	it('lasts to that player’s next turn', () => {
		const game = flatWith('sprout');
		const thrown: string[] = [];
		for (let i = 0; i < 4; i++) {
			if (i === 1) choose(game, foodCalled('pizza'));
			thrown.push(foodOf(game).id);
			throwAndLand(game, pullUp(game.turn, 45, 60));
			whileIn(game, 'rest');
		}
		expect(thrown).toEqual(['sprout', 'pizza', 'sprout', 'pizza']);
	});
});

describe.each(PROTOTYPE)('the $id, as in the prototype', ({ id, v, g, w, body, near, bite, c }) => {
	it('has its speed, fall and push from the wind', () => {
		const game = flatWith(id);
		game.wind = 5;
		letGo(game, pullUp(0, 45, MAX_PULL));
		const { vx, vy } = game.pie!;
		expect(Math.hypot(vx, vy)).toBeCloseTo(1450 * v);
		step(game, () => 0.5);
		expect((game.pie!.vx - vx) / STEP).toBeCloseTo(5 * 28 * w);
		expect((game.pie!.vy - vy) / STEP).toBeCloseTo(900 * g);
	});

	it('bursts on the other player within its reach, and no further', () => {
		for (const [away, phase] of [
			[body - 3, 'rest'],
			[body + 3, 'fly']
		] as const) {
			const game = flatWith(id);
			const foe = game.fighters[1];
			game.phase = 'fly';
			game.pie = { x: foe.x - away, y: foe.y - 60, vx: 0, vy: 0, spin: 0 };
			step(game, () => 0.5);
			expect(game.phase).toBe(phase);
		}
	});

	it('counts a landing close by only as near as it should', () => {
		// The middle of a player is 60 above their feet.
		const reach = Math.sqrt(Math.max(body, near) ** 2 - 60 ** 2);
		for (const [away, landing] of [
			[reach - 2, 'hit'],
			[reach + 2, 'miss']
		] as const) {
			const game = flatWith(id);
			game.phase = 'fly';
			// The jelly has already bounced.
			game.pie = { x: game.fighters[1].x - away, y: 599.9, vx: 0, vy: 12, spin: 0, bounced: true };
			step(game, () => 0.5);
			expect(game.landing).toBe(landing);
		}
	});

	it('takes its bite', () => {
		const game = flatWith(id);
		game.phase = 'fly';
		game.pie = { x: 900, y: 599.9, vx: 0, vy: 12, spin: 0, bounced: true };
		step(game, () => 0.5);
		const gone = game.ground.flatMap((y, x) => (y > 600.5 ? [x] : []));
		expect(gone[0]! - (900 - bite)).toBeLessThanOrEqual(1);
		expect(gone[0]).toBeGreaterThanOrEqual(900 - bite);
		expect(gone.at(-1)! - gone[0]! + 1).toBe(gone.length);
		expect(Math.abs(Math.max(...game.ground) - Math.min(600 + bite * 0.75, HEIGHT - 34))).toBeLessThan(1);
	});

	it('goes where the dots showed, in any wind', () => {
		for (const wind of [-MAX_WIND, 0, 3]) {
			// Up, and straight at the cake in front, for the jelly's bounce.
			for (const degrees of id === 'jelly' ? [50, -30] : [50]) {
				const game = flatWith(id);
				game.wind = wind;
				const pull = pullUp(0, degrees, 220);
				const dots = aimDots(game, pull);
				expect(dots).toHaveLength(7);
				letGo(game, pull);
				for (const { x, y } of dots) {
					for (let i = 0; i < 6; i++) step(game, () => 0.5);
					expect(game.pie).toMatchObject({ x, y });
				}
				expect(!!game.pie!.bounced).toBe(degrees < 0);
			}
		}
	});

	it('takes one heart for a hit, never the thrower’s, and splats in its own colours', () => {
		for (const turn of [0, 1] as Side[]) {
			const game = flat();
			game.turn = turn;
			choose(game, foodCalled(id));
			const [me, foe] = [game.fighters[turn], game.fighters[turn === 0 ? 1 : 0]];
			game.phase = 'fly';
			game.pie = { x: me.x, y: me.y - 1, vx: 0, vy: 200, spin: 0, bounced: true };
			step(game, () => 0.5);
			expect(game.landing).toBe('miss');
			expect([me.hearts, foe.hearts]).toEqual([3, 3]);
			game.bits = [];
			game.phase = 'fly';
			game.pie = { x: foe.x, y: foe.y - 60, vx: 0, vy: 0, spin: 0 };
			step(game, seeded(6));
			expect(game.landing).toBe('hit');
			expect([me.hearts, foe.hearts]).toEqual([3, 2]);
			expect(foe.splats.map((s) => s.colours)).toEqual([c]);
			expect(new Set(game.bits.map((b) => b.colour))).toEqual(new Set(c));
		}
	});
});

it('the sprout needs a direct hit: landing beside someone, where a pie would count, doesn’t', () => {
	for (const [id, landing] of [
		['sprout', 'miss'],
		['pie', 'hit']
	] as const) {
		const game = flatWith(id);
		dropAt(game, game.fighters[1].x - 60, 600);
		expect(game.landing).toBe(landing);
	}
});

describe('the jelly', () => {
	/** Drops a jelly, already moving across, and gives where it bounced and landed. */
	function drop(game: Game, x: number, vx: number) {
		game.phase = 'fly';
		game.pie = { x, y: 400, vx, vy: 300, spin: 0 };
		let last = game.pie;
		let bounce: { before: number; after: number; vx: number } | null = null;
		whileIn(game, 'fly', undefined, () => {
			if (!game.pie) return;
			if (game.pie.bounced && !bounce) bounce = { before: last.vy, after: game.pie.vy, vx: game.pie.vx };
			last = { ...game.pie };
		});
		return bounce as { before: number; after: number; vx: number } | null;
	}

	it('bounces once off the cake, leaving it whole, then splats the second time', () => {
		const game = flatWith('jelly');
		letGo(game, pullUp(0, 60, 150));
		let bounces = 0;
		let up = false;
		whileIn(game, 'fly', undefined, () => {
			if (!game.pie) return;
			if (game.pie.bounced && !up) {
				bounces++;
				expect(game.pie.vy).toBeLessThan(0);
				expect(Math.max(...game.ground)).toBe(600);
				expect(game.landing).toBeNull();
			}
			up = !!game.pie.bounced;
		});
		expect(bounces).toBe(1);
		expect(game.landing).toBe('miss');
		expect(Math.max(...game.ground)).toBeGreaterThan(600);
	});

	it('goes the way the slope sends it, losing some speed', () => {
		const level = drop(flatWith('jelly'), 900, 200)!;
		expect(level.after).toBeCloseTo(-(level.before + 900 * STEP) * 0.62);
		expect(level.vx).toBeCloseTo(200 * 0.8);
		for (const slope of [-0.5, 0.5]) {
			const game = flatWith('jelly');
			game.ground = game.ground.map((y, x) => (x > 700 && x < 1100 ? y + (x - 900) * slope : y));
			// Down the slope: to the right if the ground falls away to the right.
			expect(Math.sign(drop(game, 900, 0)!.vx)).toBe(Math.sign(slope));
		}
	});

	it('hits the other player before its bounce, or after it', () => {
		const direct = flatWith('jelly');
		expect(drop(direct, direct.fighters[1].x, 0)).toBeNull();
		expect(direct.landing).toBe('hit');
		// Reaching them and the cake at the same moment is a hit, not a bounce.
		const both = flatWith('jelly');
		both.phase = 'fly';
		both.pie = { x: both.fighters[1].x - 30, y: 599.9, vx: 2400, vy: 60, spin: 0 };
		step(both, () => 0.5);
		expect(both.landing).toBe('hit');
		const bounced = flatWith('jelly');
		expect(drop(bounced, bounced.fighters[1].x - 350, 500)).not.toBeNull();
		expect(bounced.landing).toBe('hit');
		expect(bounced.fighters.map((f) => f.hearts)).toEqual([3, 2]);
	});
});

it('the watermelon takes the biggest bite, and a player whose ground goes drops with it', () => {
	const eaten = (id: Food['id']) => {
		const game = flatWith(id);
		game.phase = 'fly';
		game.pie = { x: 900, y: 599.9, vx: 0, vy: 12, spin: 0, bounced: true };
		step(game, () => 0.5);
		return game.ground.reduce((sum, y) => sum + y - 600, 0);
	};
	for (const { id } of FOODS) if (id !== 'melon') expect(eaten('melon')).toBeGreaterThan(eaten(id) * 2);

	// One watermelon beside them is enough.
	const game = flatWith('melon');
	const foe = game.fighters[1];
	dropAt(game, foe.x - 90, 600);
	expect(game.landing).toBe('miss');
	const floor = game.ground[foe.x]!;
	expect(floor).toBeGreaterThan(640);
	for (let i = 0; i < 60; i++) step(game, () => 0.5);
	expect(foe.y).toBe(floor);
});

it.each(FOODS.slice(1))(
	'each player can reach the other with the $id from where they start, whatever the landscape and wind',
	(food) => {
		const random = seeded(5);
		for (let i = 0; i < 150; i++) {
			const game = newGame(random);
			for (const turn of [0, 1] as Side[]) {
				for (let wind = -MAX_WIND; wind <= MAX_WIND; wind++) {
					const ready: Game = { ...game, turn, wind, foods: [food, food] };
					// The pizza glides and is blown about, so it may need throwing low, softly or into the wind.
					const found =
						(food.id === 'pizza' ? pullThatHits(ready, 6, 45) : pullThatHits(ready)) ??
						pullThatHits(ready, -20, 180, MIN_PULL);
					expect(found, `game ${i}, player ${turn}, wind ${wind}`).not.toBeNull();
				}
			}
		}
	},
	60_000
);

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
