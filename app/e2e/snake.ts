// Plays Snake (AB#203) at the wall, for the tests. A test says where each fruit goes, and the game's own rules, run here
// too, say how long to wait for the snake to get somewhere.
import { expect, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';
import { advance, COLS, newGame, ROWS, type Direction, type SnakeGame, type Square } from '../src/lib/snake.ts';

export type { Square };

export const region = (page: Page) => page.getByRole('region', { name: 'Snake' });
export const canvas = (page: Page) => region(page).locator('canvas');
export const choice = (page: Page, name: string) =>
	page.getByRole('group', { name: 'Player' }).getByRole('button', { name });
export const score = (page: Page, n: number) => region(page).getByRole('img', { name: `Score ${n}`, exact: true });

/** The page's clock moves this much between drawings, in milliseconds. */
const FRAME = 16;

/** Opens Snake with the time standing still. */
export async function open(page: Page, url = '/games/snake') {
	await page.goto(url);
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
	// Always on a whole half-minute, so the drawing is the same each run.
	const HALF_MINUTE = 30_000;
	const from = new Date(NOW).getTime();
	const passed = (await page.evaluate(() => Date.now())) - from;
	await page.clock.pauseAt(new Date(from + (Math.floor(passed / HALF_MINUTE) + 1) * HALF_MINUTE));
}

/** The game going straight on, with its fruit where it's asked for, and the random numbers that put it there. */
function straightOn(fruit: Square[]) {
	const numbers: number[] = [];
	let placed = 0;
	const game = { current: null as SnakeGame | null };
	const next = () => {
		const [x, y] = fruit[Math.min(placed++, fruit.length - 1)]!;
		const body: Square[] = game.current?.body ?? [
			[6, 5],
			[5, 5],
			[4, 5],
			[3, 5]
		];
		// Its place among the squares the snake isn't on, down each column in turn.
		let index = 0;
		let free = 0;
		for (let a = 0; a < COLS; a++) {
			for (let b = 0; b < ROWS; b++) {
				if (body.some(([u, v]) => u === a && v === b)) continue;
				if (a < x || (a === x && b < y)) index++;
				free++;
			}
		}
		numbers.push((index + 0.5) / free);
		return numbers.at(-1)!;
	};
	game.current = newGame(next);
	return { game: game.current, next, numbers };
}

/** How long after Start until the snake, going straight on, is somewhere. */
export function msUntil(fruit: Square[], there: (game: SnakeGame) => boolean): number {
	const { game, next } = straightOn(fruit);
	for (let ms = 0; ms < 60_000; ms += FRAME) {
		if (there(game)) return ms;
		advance(game, FRAME / 1000, next);
	}
	throw new Error('It never gets there');
}

/** Chooses a player on the page that's open, and starts, with the fruit in these squares, one after another. */
export async function start(page: Page, name: string, fruit: Square[]) {
	const { game, next, numbers } = straightOn(fruit);
	for (let i = 0; i < 3000 && numbers.length < fruit.length; i++) advance(game, FRAME / 1000, next);
	await choice(page, name).click();
	await page.evaluate((numbers) => {
		let i = 0;
		// Over again for Play again.
		Math.random = () => numbers[i++ % numbers.length]!;
	}, numbers);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(score(page, 0)).toBeVisible();
}

/** Swipes with the mouse, in the middle of the game. */
export async function swipe(page: Page, way: Direction) {
	const [across, down] = { up: [0, -60], down: [0, 60], left: [-60, 0], right: [60, 0] }[way] as Square;
	await page.mouse.move(960, 500);
	await page.mouse.down();
	await page.mouse.move(960 + across, 500 + down);
	await page.mouse.up();
}

/** Turns it round into itself, when it's going right and at least five squares long. */
export async function crash(page: Page) {
	await swipe(page, 'down');
	await swipe(page, 'left');
	await page.clock.runFor(230);
	// While the turn left is waiting or just made, so this one is made at the very next square.
	await swipe(page, 'up');
	await page.clock.runFor(460);
}

/** The middle row of the board, which the snake starts on, as it's drawn. */
export const bodyPixels = (page: Page) =>
	page
		.locator('canvas')
		.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 380, c.width, 60).data.join());

/** It counts down 3, 2, 1 with the snake where it was, then carries on. */
export async function countsDown(page: Page, held: string) {
	const count = region(page).getByRole('status');
	for (const n of ['3', '2', '1']) {
		await expect(count).toHaveText(n);
		expect((await bodyPixels(page)) === held, `the snake is where it was at ${n}`).toBe(true);
		await page.clock.runFor(750);
	}
	await expect(count).toBeHidden();
	await page.clock.runFor(500);
	expect((await bodyPixels(page)) === held, 'the snake carries on').toBe(false);
}
