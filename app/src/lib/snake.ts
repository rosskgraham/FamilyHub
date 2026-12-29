// Snake (AB#203): a game for one, steered by swiping. The rules and numbers are the prototype's
// (design/mockups/games/snake.html). It's drawn by snake-scene.ts.

/** The board, in squares. */
export const COLS = 30;
export const ROWS = 11;
/** How far a finger moves before the snake turns, in the prototype's pixels. */
export const SWIPE = 34;

/** Squares a second: at the start, more for each fruit, and at most. */
const START_SPEED = 4.5;
const FASTER = 0.18;
const FASTEST = 11;
/** Counted down from before the snake moves, at so many a second. */
const COUNT_FROM = 3;
const COUNT_RATE = 1.4;
const START_LENGTH = 4;
/** The most turns that wait for the snake to reach the next square. */
const MOST_TURNS = 2;

/** A turn this soon after leaving a square is made from that square, rather than waiting for the next. */
const LATE = 0.35;

/** The most fruit there's room to eat. */
export const MOST_FRUIT = COLS * ROWS - START_LENGTH;

/** A square on the board: how many across, then how many down. */
export type Square = [number, number];
export type Direction = 'up' | 'down' | 'left' | 'right';
export const STEPS: Record<Direction, Square> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export const FRUITS = ['strawberry', 'orange', 'grapes'] as const;
export type Fruit = (typeof FRUITS)[number];

export interface SnakeGame {
	/** `count` before it moves, `held` while it's paused, and `over` once it's run into itself. */
	phase: 'count' | 'run' | 'held' | 'over';
	/** The countdown, while it's on. */
	count: number;
	/** From the head to the last square of the tail. */
	body: Square[];
	/** The square the tail is leaving, unless it's just grown. */
	leaving: Square | null;
	direction: Direction;
	/** Whether it turned at the square it last left. */
	turned: boolean;
	/** Turns still to make, one at each square. */
	turns: Direction[];
	/** Where the fruit is, or nowhere once the snake fills the board. */
	fruit: Square | null;
	kind: Fruit;
	score: number;
	/** How far it is into its next square, from 0 to 1. */
	along: number;
	/** How much the head has swelled from eating, from 1 down to 0. */
	bite: number;
	/** Seconds since the game started, but for pauses. */
	time: number;
}

const same = (a: Square, b: Square) => a[0] === b[0] && a[1] === b[1];

/** Puts the next fruit on a square the snake isn't on. `next` gives numbers from 0 up to but not including 1. */
function placeFruit(game: SnakeGame, next: () => number) {
	const free: Square[] = [];
	for (let x = 0; x < COLS; x++) {
		for (let y = 0; y < ROWS; y++) if (!game.body.some((part) => same(part, [x, y]))) free.push([x, y]);
	}
	game.fruit = free[Math.floor(next() * free.length)] ?? null;
	game.kind = FRUITS[(FRUITS.indexOf(game.kind) + 1) % FRUITS.length]!;
}

/** A new game, about to count down. */
export function newGame(next: () => number): SnakeGame {
	const y = Math.floor(ROWS / 2);
	const game: SnakeGame = {
		phase: 'count',
		count: COUNT_FROM,
		body: Array.from({ length: START_LENGTH }, (_, i): Square => [START_LENGTH + 2 - i, y]),
		leaving: [2, y],
		direction: 'right',
		turned: false,
		turns: [],
		fruit: null,
		kind: 'strawberry',
		score: 0,
		along: 0,
		bite: 0,
		time: 0
	};
	placeFruit(game, next);
	return game;
}

/** Keeps the snake still, until `carryOn`. */
export function hold(game: SnakeGame) {
	if (game.phase !== 'over') game.phase = 'held';
}

/** Counts down again, then carries on from the same place. */
export function carryOn(game: SnakeGame) {
	if (game.phase !== 'held') return;
	game.phase = 'count';
	game.count = COUNT_FROM;
}

/** Squares a second. */
export const speedOf = (score: number) => Math.min(FASTEST, START_SPEED + score * FASTER);

/** Turns at the next square, or the one just left if `turnLate` can, or after a turn that's waiting. Never the way it's going, nor straight back. */
export function turn(game: SnakeGame, to: Direction) {
	if ((game.phase !== 'run' && game.phase !== 'count') || game.turns.length >= MOST_TURNS) return;
	const from = STEPS[game.turns.at(-1) ?? game.direction];
	// Both across, or both up and down.
	if ((from[0] === 0) === (STEPS[to][0] === 0)) return;
	game.turns.push(to);
}

/** Which way a finger has gone, or null until it's gone far enough. */
export function swiped(across: number, down: number): Direction | null {
	if (Math.max(Math.abs(across), Math.abs(down)) < SWIPE) return null;
	if (Math.abs(across) > Math.abs(down)) return across > 0 ? 'right' : 'left';
	return down > 0 ? 'down' : 'up';
}

/** The next square that way, round to the other side at an edge. */
function beside([x, y]: Square, way: Direction): Square {
	const [across, down] = STEPS[way];
	return [(x + across + COLS) % COLS, (y + down + ROWS) % ROWS];
}

/** Whether a head there runs into the snake. The last square is free by the time the head gets there. Fruit is never on
 * the snake, so it isn't growing. */
const hits = (body: Square[], head: Square) => body.slice(0, -1).some((part) => same(part, head));

/** On to the next square. */
function move(game: SnakeGame, next: () => number) {
	const way = game.turns.shift();
	game.turned = way !== undefined;
	game.direction = way ?? game.direction;
	const head = beside(game.body[0]!, game.direction);
	if (hits(game.body, head)) {
		game.phase = 'over';
		game.bite = 0;
		return;
	}
	game.body.unshift(head);
	if (game.fruit && same(head, game.fruit)) {
		game.score++;
		game.bite = 1;
		game.leaving = null;
		placeFruit(game, next);
	} else {
		game.leaving = game.body.pop()!;
	}
}

/**
 * Makes a turn that came just after a square from that square, by taking the last move again. Not if it turned there
 * already, has just eaten, or would run into itself: then the turn waits for the next square.
 */
function turnLate(game: SnakeGame, next: () => number) {
	const [to] = game.turns;
	if (!to || game.turned || !game.leaving || game.along >= LATE) return;
	const body = [...game.body.slice(1), game.leaving];
	if (hits(body, beside(body[0]!, to))) return;
	game.body = body;
	move(game, next);
}

/** Moves the game on by so many seconds. */
export function advance(game: SnakeGame, seconds: number, next: () => number) {
	if (game.phase !== 'count' && game.phase !== 'run') return;
	game.time += seconds;
	game.bite = Math.max(0, game.bite - seconds * 3);
	if (game.phase === 'count') {
		game.count -= seconds * COUNT_RATE;
		if (game.count <= 0) game.phase = 'run';
		return;
	}
	turnLate(game, next);
	game.along += seconds * speedOf(game.score);
	while (game.along >= 1 && game.phase === 'run') {
		game.along -= 1;
		move(game, next);
	}
}

/** How a finished game did, against the best scores by Member from before it. `player` is null for a Guest. */
export function verdict(score: number, player: string | null, bests: Record<string, number>): string {
	if (player === null || score === 0) return 'You ran into yourself.';
	const best = Math.max(0, ...Object.values(bests));
	const own = bests[player] ?? 0;
	if (score > best) return 'The best score today!';
	if (score === best) return 'Level with the best score today!';
	return score > own ? 'Your best today.' : `Your best today is ${own}.`;
}
