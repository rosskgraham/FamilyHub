// Family Wars (AB#198): two players take turns to throw custard pies across a cake landscape. This is the game itself:
// the landscape, throw, wind, hits, bites and turns, apart from the drawing (family-wars-scene.ts). The numbers are the
// prototype's (design/mockups/games/family-wars.html), agreed by playing it. Nothing here is saved.

/** The size of the game, the Hub's main area, in its own pixels. */
export const WIDTH = 1856;
export const HEIGHT = 764;

export const HEARTS = 3;
/** One step of the game, in seconds. Steps are always this long, so a throw goes the same way at any frame rate. */
export const STEP = 1 / 120;

/** The furthest pull that counts, and the shortest that throws. */
export const MAX_PULL = 300;
export const MIN_PULL = 40;
const SLOWEST = 300;
const FASTEST = 1450;

const GRAVITY = 900;
/** The strongest wind, either way, and how hard each point of it pushes the pie. */
export const MAX_WIND = 5;
const WIND_PUSH = 28;

/** How near the middle of the other player a pie bursts on them, and how near one that lands still counts as a hit. */
const TOUCHES = 72;
const NEAR_MISS = 110;
const BITE = 62;
/** A bite never goes through the bottom of the cake. */
const LOWEST_GROUND = HEIGHT - 34;
/** How far past the sides and the bottom a pie is gone for good. */
const PAST_SIDE = 400;
const PAST_BOTTOM = 40;
const FALL_SPEED = 420;
/** Seconds from a pie landing to the next turn. */
const REST = 1.3;

/** How fast the winner jumps, in radians a second with a jump every half turn, and the most seconds they do it for. */
const JUMPING = 6;
const JUMPS_FOR = 10;

const DOTS = 7;
const STEPS_PER_DOT = 6;

/** Numbers from 0 up to but not including 1, as Math.random gives. The tests pass their own. */
export type Random = () => number;

/** The player on the left is 0, and on the right 1. */
export type Side = 0 | 1;

export interface Point {
	x: number;
	y: number;
}

export interface Fighter extends Point {
	/** Which way they face: 1 to the right, -1 to the left. */
	dir: 1 | -1;
	hearts: number;
	/** The custard on them, one for each hit, from the middle of their body. */
	splats: { x: number; y: number; r: number }[];
	/** 1 when they're hit, down to 0 as the hop ends. */
	hop: number;
}

export interface Pie extends Point {
	vx: number;
	vy: number;
	spin: number;
}

/** A blob of custard flying off a splat. */
interface Bit extends Point {
	vx: number;
	vy: number;
	r: number;
	left: number;
	filling: boolean;
}

/** Where a finger went down, and where it is now. */
export interface Pull {
	from: Point;
	to: Point;
}

export type Landing = 'hit' | 'miss' | 'off';

export interface Game {
	fighters: [Fighter, Fighter];
	/** The height of the cake's top at each pixel across, from the top of the game down. A bite makes a new list. */
	ground: number[];
	/** Whole points, below 0 to the left. */
	wind: number;
	turn: Side;
	/** Taking aim, the pie in the air, the pause after it lands, or the end. */
	phase: 'aim' | 'fly' | 'rest' | 'over';
	pie: Pie | null;
	landing: Landing | null;
	throws: number;
	bits: Bit[];
	/** Seconds left of the pause after a pie lands. */
	rest: number;
	/** When it ended, in seconds since the game began, or null until then. */
	ended: number | null;
	/** Seconds since the game began, and how far the clouds have blown. */
	time: number;
	drift: number;
}

const between = (random: Random, a: number, b: number) => a + random() * (b - a);
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const other = (side: Side): Side => (side === 0 ? 1 : 0);

const newWind = (random: Random) => Math.round(between(random, -MAX_WIND, MAX_WIND)) || 0;

/** Rolling cake with one bigger hill, flat where the players stand. */
function landscape(random: Random, stands: Point[]): number[] {
	const a = between(random, 0, 6);
	const b = between(random, 0, 6);
	const hill = between(random, 90, 250);
	const middle = between(random, WIDTH * 0.4, WIDTH * 0.6);
	const wide = between(random, 170, 280);
	return Array.from({ length: WIDTH + 1 }, (_, i) => {
		let y =
			600 + 24 * Math.sin(i / 150 + a) + 14 * Math.sin(i / 61 + b) - hill * Math.exp(-(((i - middle) / wide) ** 2));
		for (const stand of stands) {
			const k = clamp((Math.abs(i - stand.x) - 70) / 90, 0, 1);
			y = stand.y * (1 - k) + y * k;
		}
		return y;
	});
}

export function newGame(random: Random): Game {
	const fighter = (dir: 1 | -1): Fighter => {
		const inset = between(random, 170, 300);
		return {
			x: dir === 1 ? inset : WIDTH - inset,
			y: between(random, 540, 630),
			dir,
			hearts: HEARTS,
			splats: [],
			hop: 0
		};
	};
	const fighters: [Fighter, Fighter] = [fighter(1), fighter(-1)];
	return {
		fighters,
		ground: landscape(random, fighters),
		turn: random() < 0.5 ? 0 : 1,
		wind: newWind(random),
		phase: 'aim',
		pie: null,
		landing: null,
		throws: 0,
		bits: [],
		rest: 0,
		ended: null,
		time: 0,
		drift: 0
	};
}

/** Where a player holds their pie, and it's thrown from. */
export const hand = ({ x, y, dir }: Fighter): Point => ({ x: x + dir * 34, y: y - 134 });

/** The throw a pull makes: the opposite way, and harder the further it goes, up to MAX_PULL. Null if it's too short. */
export function throwOf({ from, to }: Pull): { power: number; vx: number; vy: number } | null {
	const dx = from.x - to.x;
	const dy = from.y - to.y;
	const length = Math.hypot(dx, dy);
	if (length < MIN_PULL) return null;
	const power = Math.min(length, MAX_PULL) / MAX_PULL;
	const speed = SLOWEST + power * (FASTEST - SLOWEST);
	return { power, vx: (dx / length) * speed, vy: (dy / length) * speed };
}

/** Moves a pie on by one step. */
function fly(pie: Pie, wind: number) {
	pie.vx += wind * WIND_PUSH * STEP;
	pie.vy += GRAVITY * STEP;
	pie.x += pie.vx * STEP;
	pie.y += pie.vy * STEP;
	pie.spin += 7 * STEP;
}

/** The start of the way a pull would throw the pie, as dots. None if it's too short to throw. */
export function aimDots(game: Game, pull: Pull): Point[] {
	const thrown = throwOf(pull);
	if (!thrown) return [];
	const pie: Pie = { ...hand(game.fighters[game.turn]), vx: thrown.vx, vy: thrown.vy, spin: 0 };
	return Array.from({ length: DOTS }, () => {
		for (let i = 0; i < STEPS_PER_DOT; i++) fly(pie, game.wind);
		return { x: pie.x, y: pie.y };
	});
}

/** Lets go of a pull. One that's too short throws nothing, and keeps the turn. */
export function letGo(game: Game, pull: Pull) {
	const thrown = throwOf(pull);
	if (game.phase !== 'aim' || !thrown) return;
	game.pie = { ...hand(game.fighters[game.turn]), vx: thrown.vx, vy: thrown.vy, spin: 0 };
	game.throws++;
	game.phase = 'fly';
}

function splat(game: Game, { x, y }: Point, count: number, random: Random) {
	for (let i = 0; i < count; i++) {
		const angle = between(random, 0, 6.3);
		const speed = between(random, 80, 420);
		game.bits.push({
			x,
			y,
			vx: Math.cos(angle) * speed,
			vy: Math.sin(angle) * speed - 160,
			r: between(random, 5, 15),
			left: between(random, 0.5, 1.1),
			filling: random() < 0.3
		});
	}
}

/** Custard everywhere, for the end of the game. */
export function celebrate(game: Game, random: Random) {
	for (let i = 0; i < 5; i++)
		splat(game, { x: between(random, 300, WIDTH - 300), y: between(random, 150, 400) }, 16, random);
}

/** How far a point is from the middle of a player's body. */
const awayFrom = (fighter: Fighter, { x, y }: Point) => Math.hypot(x - fighter.x, y - (fighter.y - 60));

/** The cake with a bite out of it. A new list, so the drawing can tell that it's changed. */
function bitten(before: number[], { x, y }: Point): number[] {
	const ground = [...before];
	for (let i = Math.max(0, Math.ceil(x - BITE)); i <= Math.min(WIDTH, x + BITE); i++) {
		const bottom = y + Math.sqrt(BITE ** 2 - (i - x) ** 2) * 0.75;
		if (ground[i]! < bottom) ground[i] = Math.min(bottom, LOWEST_GROUND);
	}
	return ground;
}

// Only the other player can be hit, so a throw never costs the thrower a heart.
function land(game: Game, pie: Pie, random: Random) {
	const foe = game.fighters[other(game.turn)];
	splat(game, pie, 22, random);
	if (awayFrom(foe, pie) < NEAR_MISS) {
		game.landing = 'hit';
		foe.hearts--;
		foe.hop = 1;
		foe.splats.push({ x: between(random, -24, 24), y: between(random, -26, 22), r: between(random, 20, 30) });
	} else {
		game.landing = pie.x < 0 || pie.x > WIDTH || pie.y >= HEIGHT ? 'off' : 'miss';
		if (pie.y < HEIGHT && pie.x > -BITE && pie.x < WIDTH + BITE) game.ground = bitten(game.ground, pie);
	}
	game.pie = null;
	game.phase = 'rest';
	game.rest = REST;
}

function hasLanded({ fighters, ground, turn }: Game, pie: Pie): boolean {
	const under = ground[Math.round(pie.x)];
	return (
		awayFrom(fighters[other(turn)], pie) < TOUCHES ||
		(under !== undefined && pie.y >= under) ||
		pie.y > HEIGHT + PAST_BOTTOM ||
		pie.x < -PAST_SIDE ||
		pie.x > WIDTH + PAST_SIDE
	);
}

/** Moves the whole game on by one step. */
export function step(game: Game, random: Random) {
	game.time += STEP;
	game.drift += game.wind * 3 * STEP;
	for (const f of game.fighters) {
		// Someone whose ground has been bitten away drops down to it.
		f.y = Math.min(game.ground[Math.round(f.x)]!, f.y + FALL_SPEED * STEP);
		f.hop = Math.max(0, f.hop - 1.4 * STEP);
	}
	for (const bit of game.bits) {
		bit.left -= STEP;
		bit.vy += GRAVITY * STEP;
		bit.x += bit.vx * STEP;
		bit.y += bit.vy * STEP;
	}
	game.bits = game.bits.filter((bit) => bit.left > 0);

	if (game.phase === 'fly' && game.pie) {
		fly(game.pie, game.wind);
		if (hasLanded(game, game.pie)) land(game, game.pie, random);
	} else if (game.phase === 'rest') {
		game.rest -= STEP;
		if (game.rest > 0) return;
		if (winner(game) !== null) {
			game.phase = 'over';
			game.ended = game.time;
			return;
		}
		game.turn = other(game.turn);
		game.wind = newWind(random);
		game.phase = 'aim';
	}
}

/** Who's won, once the other player has no hearts left. */
export function winner({ fighters }: Game): Side | null {
	if (fighters[0].hearts <= 0) return 1;
	return fighters[1].hearts <= 0 ? 0 : null;
}

/** Whether the game's over and the winner has stopped jumping: the last time they land within JUMPS_FOR seconds. */
export function settled({ ended, time }: Game): boolean {
	const jump = Math.PI / JUMPING;
	return ended !== null && time >= Math.floor((ended + JUMPS_FOR) / jump) * jump;
}

/** How far across to point at a pie that's gone off the top, or null while it can be seen. */
export function arrowAt(pie: Pie | null): number | null {
	return pie && pie.y < -20 ? clamp(pie.x, 30, WIDTH - 30) : null;
}

/** How a player moves on the spot: the hop when hit or winning, the bob, and a blink. All still if they're to keep still. */
export function pose(
	{ x, hop }: Fighter,
	time: number,
	won: boolean,
	still: boolean
): { up: number; bob: number; blink: boolean } {
	if (still) return { up: 0, bob: 0, blink: false };
	return {
		up: Math.sin(hop * Math.PI) * 34 + (won ? Math.abs(Math.sin(time * JUMPING)) * 24 : 0),
		bob: Math.sin(time * 3 + x) * 2,
		blink: time % 4 < 0.13
	};
}
