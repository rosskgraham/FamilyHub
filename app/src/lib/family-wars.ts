// Family Wars (AB#198): two players take turns to throw food across a cake landscape. This is the game itself: the
// landscape, foods, throw, wind, hits, bites and turns, apart from the drawing (family-wars-scene.ts). The numbers are
// the prototype's (design/mockups/games/family-wars.html), agreed by playing it. Nothing here is saved.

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
/** The strongest wind, either way, and how hard each point of it pushes a custard pie. */
export const MAX_WIND = 5;
const WIND_PUSH = 28;

/** Something to throw (AB#202). Its speed, fall and push from the wind are against the custard pie's. */
export interface Food {
	id: 'pie' | 'sprout' | 'jelly' | 'melon' | 'pizza';
	name: string;
	/** How it flies, for whoever's choosing. */
	about: string;
	speed: number;
	fall: number;
	blown: number;
	/** How near the middle of the other player it bursts on them, and how near a landing still counts as a hit. */
	touches: number;
	near: number;
	/** How far each way it bites the cake. */
	bite: number;
	/** How much of its speed off the cake it keeps when it bounces, which it does once. 0 if it doesn't. */
	bounce: number;
	spins: boolean;
	/** Its splat: mostly the first colour, with some of the second. */
	colours: readonly [string, string];
	/** How many blobs fly off its splat. */
	blobs: number;
}

const PIE: Food = {
	id: 'pie',
	name: 'Custard pie',
	about: 'Flies in a curve. Landing close is enough.',
	speed: 1,
	fall: 1,
	blown: 1,
	touches: 72,
	near: 110,
	bite: 62,
	bounce: 0,
	spins: true,
	colours: ['#fff6d6', '#f2c14e'],
	blobs: 22
};

/** In the order they're shown. */
export const FOODS: readonly Food[] = [
	PIE,
	{
		...PIE,
		id: 'sprout',
		name: 'Sprout',
		about: 'Fast and hardly blown about, but needs a direct hit.',
		speed: 1.3,
		blown: 0.3,
		touches: 76,
		near: 0,
		bite: 26,
		colours: ['#6fae3c', '#a9d36f']
	},
	{
		...PIE,
		id: 'jelly',
		name: 'Jelly',
		about: 'Bounces once, then splats.',
		speed: 0.95,
		touches: 62,
		near: 66,
		bite: 46,
		bounce: 0.62,
		colours: ['#e5355f', '#ff8fa8']
	},
	{
		...PIE,
		id: 'melon',
		name: 'Watermelon',
		about: 'Heavy, so pull hard. Takes a huge bite out of the cake.',
		speed: 0.96,
		fall: 1.15,
		blown: 0.3,
		touches: 70,
		near: 84,
		bite: 125,
		colours: ['#e8414e', '#2f8f46'],
		blobs: 40
	},
	{
		...PIE,
		id: 'pizza',
		name: 'Pizza frisbee',
		about: 'Glides nearly straight, but the wind takes it.',
		speed: 0.8,
		fall: 0.36,
		blown: 2.4,
		touches: 74,
		near: 94,
		bite: 34,
		spins: false,
		colours: ['#f3b63f', '#c9382b']
	}
];

/** A bite never goes through the bottom of the cake. */
const LOWEST_GROUND = HEIGHT - 34;
/** How far past the sides and the bottom a throw is gone for good. */
const PAST_SIDE = 400;
const PAST_BOTTOM = 40;
const FALL_SPEED = 420;
/** Seconds from a throw landing to the next turn. */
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
	/** The food on them, one for each hit, from the middle of their body. */
	splats: { x: number; y: number; r: number; colours: Food['colours'] }[];
	/** 1 when they're hit, down to 0 as the hop ends. */
	hop: number;
}

/** What's in the air, whichever food it is: the one chosen by whoever's turn it is. */
export interface Pie extends Point {
	vx: number;
	vy: number;
	spin: number;
	bounced?: boolean;
}

/** A blob of food flying off a splat. */
interface Bit extends Point {
	vx: number;
	vy: number;
	r: number;
	left: number;
	colour: string;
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
	/** What each player has chosen to throw, kept from one of their turns to the next. */
	foods: [Food, Food];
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
		foods: [PIE, PIE],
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

/** What the player whose turn it is has chosen. */
export const foodOf = ({ foods, turn }: Game): Food => foods[turn];

/** Chooses what the player whose turn it is will throw. Only while they take aim. */
export function choose(game: Game, food: Food) {
	if (game.phase === 'aim') game.foods[game.turn] = food;
}

/** Where a player holds their food, and it's thrown from. */
export const hand = ({ x, y, dir }: Fighter): Point => ({ x: x + dir * 34, y: y - 134 });

/** The throw a pull makes: the opposite way, and harder the further it goes, up to MAX_PULL. Null if it's too short. */
export function throwOf({ from, to }: Pull, food = PIE): { power: number; vx: number; vy: number } | null {
	const dx = from.x - to.x;
	const dy = from.y - to.y;
	const length = Math.hypot(dx, dy);
	if (length < MIN_PULL) return null;
	const power = Math.min(length, MAX_PULL) / MAX_PULL;
	const speed = (SLOWEST + power * (FASTEST - SLOWEST)) * food.speed;
	return { power, vx: (dx / length) * speed, vy: (dy / length) * speed };
}

/** Moves a pie on by one step. */
function fly(pie: Pie, food: Food, wind: number) {
	pie.vx += wind * WIND_PUSH * food.blown * STEP;
	pie.vy += GRAVITY * food.fall * STEP;
	pie.x += pie.vx * STEP;
	pie.y += pie.vy * STEP;
	if (food.spins) pie.spin += 7 * STEP;
}

const inCake = (ground: number[], { x, y }: Point) => {
	const top = ground[Math.round(x)];
	return top !== undefined && y >= top;
};

/** Bounces a pie off the cake, the way the slope sends it. */
function bounce(pie: Pie, food: Food, ground: number[]) {
	const i = clamp(Math.round(pie.x), 8, WIDTH - 8);
	const slope = (ground[i + 8]! - ground[i - 8]!) / 16;
	const length = Math.hypot(slope, 1);
	const away = { x: slope / length, y: -1 / length };
	const into = pie.vx * away.x + pie.vy * away.y;
	pie.vx = (pie.vx - 2 * into * away.x) * 0.8;
	pie.vy = (pie.vy - 2 * into * away.y) * food.bounce;
	pie.y = ground[i]! - 4;
	pie.bounced = true;
}

/** The start of the way a pull would throw the pie, as dots. None if it's too short to throw. */
export function aimDots(game: Game, pull: Pull): Point[] {
	const food = foodOf(game);
	const thrown = throwOf(pull, food);
	if (!thrown) return [];
	const pie: Pie = { ...hand(game.fighters[game.turn]), vx: thrown.vx, vy: thrown.vy, spin: 0 };
	return Array.from({ length: DOTS }, () => {
		for (let i = 0; i < STEPS_PER_DOT; i++) {
			fly(pie, food, game.wind);
			if (food.bounce && !pie.bounced && inCake(game.ground, pie)) bounce(pie, food, game.ground);
		}
		return { x: pie.x, y: pie.y };
	});
}

/** Lets go of a pull. One that's too short throws nothing, and keeps the turn. */
export function letGo(game: Game, pull: Pull) {
	const thrown = throwOf(pull, foodOf(game));
	if (game.phase !== 'aim' || !thrown) return;
	game.pie = { ...hand(game.fighters[game.turn]), vx: thrown.vx, vy: thrown.vy, spin: 0 };
	game.throws++;
	game.phase = 'fly';
}

function splat(game: Game, { x, y }: Point, count: number, [most, some]: Food['colours'], random: Random) {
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
			colour: random() < 0.3 ? some : most
		});
	}
}

/** Custard everywhere, for the end of the game. */
export function celebrate(game: Game, random: Random) {
	for (let i = 0; i < 5; i++)
		splat(game, { x: between(random, 300, WIDTH - 300), y: between(random, 150, 400) }, 16, PIE.colours, random);
}

/** How far a point is from the middle of a player's body. */
const awayFrom = (fighter: Fighter, { x, y }: Point) => Math.hypot(x - fighter.x, y - (fighter.y - 60));

/** The cake with a bite out of it. A new list, so the drawing can tell that it's changed. */
function bitten(before: number[], { x, y }: Point, bite: number): number[] {
	const ground = [...before];
	for (let i = Math.max(0, Math.ceil(x - bite)); i <= Math.min(WIDTH, x + bite); i++) {
		const bottom = y + Math.sqrt(bite ** 2 - (i - x) ** 2) * 0.75;
		if (ground[i]! < bottom) ground[i] = Math.min(bottom, LOWEST_GROUND);
	}
	return ground;
}

// Only the other player can be hit, so a throw never costs the thrower a heart.
function land(game: Game, pie: Pie, random: Random) {
	const foe = game.fighters[other(game.turn)];
	const { touches, near, bite, colours, blobs } = foodOf(game);
	splat(game, pie, blobs, colours, random);
	if (awayFrom(foe, pie) < Math.max(touches, near)) {
		game.landing = 'hit';
		foe.hearts--;
		foe.hop = 1;
		foe.splats.push({
			x: between(random, -24, 24),
			y: between(random, -26, 22),
			r: between(random, 20, 30),
			colours
		});
	} else {
		game.landing = pie.x < 0 || pie.x > WIDTH || pie.y >= HEIGHT ? 'off' : 'miss';
		if (pie.y < HEIGHT && pie.x > -bite && pie.x < WIDTH + bite) game.ground = bitten(game.ground, pie, bite);
	}
	game.pie = null;
	game.phase = 'rest';
	game.rest = REST;
}

const touching = (game: Game, pie: Pie) => awayFrom(game.fighters[other(game.turn)], pie) < foodOf(game).touches;

function hasLanded(game: Game, pie: Pie): boolean {
	return (
		touching(game, pie) ||
		inCake(game.ground, pie) ||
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
		const food = foodOf(game);
		fly(game.pie, food, game.wind);
		if (food.bounce && !game.pie.bounced && inCake(game.ground, game.pie) && !touching(game, game.pie)) {
			bounce(game.pie, food, game.ground);
			splat(game, game.pie, 6, food.colours, random);
		} else if (hasLanded(game, game.pie)) land(game, game.pie, random);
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
