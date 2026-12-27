// Plays Family Wars (AB#198) at the wall, for the tests. With every random number the same, the landscape, the wind
// (none) and who throws first (the player on the right) are the same each game, so a throw found here to hit does so on
// the screen too.
import { expect, type Locator, type Page } from '@playwright/test';
import { choose, FOODS, letGo, newGame, step, type Food, type Pull, type Side } from '../src/lib/family-wars.ts';

const HALF = () => 0.5;

export const choice = (page: Page, name: string) =>
	page.getByRole('group', { name: 'Players' }).getByRole('button', { name });
export const wars = (page: Page) => page.getByRole('region', { name: 'Family Wars' });
export const player = (page: Page, name: string) => wars(page).getByRole('group', { name, exact: true });
export const says = (page: Page) => wars(page).getByRole('status');
/** The game's own canvas, not the foods' pictures. */
export const game = (page: Page) => wars(page).locator('> canvas');
export const food = (page: Page, name: string) => wars(page).getByRole('button', { name, exact: true });
const pixels = (canvas: Locator) => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
export const picture = (page: Page) => pixels(game(page));

/** Makes the page's random numbers all a half or, from a seed, varied but the same every run (mulberry32). */
export async function fixRandom(page: Page, seed: number | null = null) {
	await page.evaluate((from) => {
		let seed = from ?? 0;
		Math.random = () => {
			if (from === null) return 0.5;
			seed = (seed + 0x6d2b79f5) | 0;
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
		};
	}, seed);
}

/** Chooses two players on the page that's open, and starts. */
export async function startWars(page: Page, left: string, right: string, seed: number | null = null) {
	await choice(page, left).click();
	await choice(page, right).click();
	await fixRandom(page, seed);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(says(page)).toContainText('pull back and let go');
}

/** Pulls back from the middle of the game, by so far across and down, and holds. */
export async function pullBack(page: Page, { x, y }: { x: number; y: number }) {
	await page.mouse.move(960, 480);
	await page.mouse.down();
	await page.mouse.move(960 + x, 480 + y, { steps: 3 });
}

/** The pull that hits the other player, when the random numbers are all a half. */
export function pullThatHits(turn: Side, id: Food['id'] = 'pie'): { x: number; y: number } {
	for (let across = 100; across <= 210; across += 5) {
		const to = { x: turn === 0 ? -across : across, y: across };
		const pull: Pull = { from: { x: 0, y: 0 }, to };
		const game = newGame(HALF);
		game.turn = turn;
		choose(
			game,
			FOODS.find((food) => food.id === id)!
		);
		letGo(game, pull);
		while (game.phase === 'fly') step(game, HALF);
		if (game.landing === 'hit') return to;
	}
	throw new Error('No pull hits');
}

/** Counts how many times the game is drawn, from when the page next opens (AB#201). Read it with `drawings`. */
export async function countDrawings(page: Page) {
	await page.addInitScript(() => {
		const w = window as unknown as { drawings: number };
		w.drawings = 0;
		let counted = false;
		const context = CanvasRenderingContext2D.prototype;
		for (const name of ['drawImage', 'fillRect', 'fill', 'stroke'] as const) {
			const real = context[name] as (...args: unknown[]) => void;
			(context as unknown as Record<string, unknown>)[name] = function (
				this: CanvasRenderingContext2D,
				...args: unknown[]
			) {
				// All that's drawn in one refresh is one drawing. Canvases that aren't on the page don't count.
				if (this.canvas.isConnected && !counted) {
					counted = true;
					w.drawings++;
					requestAnimationFrame(() => (counted = false));
				}
				return real.apply(this, args);
			};
		}
	});
}
const drawings = (page: Page) => page.evaluate(() => (window as unknown as { drawings: number }).drawings);

/** How many times the game is drawn, and how many times the screen refreshes, while so many milliseconds pass. */
export async function drawnIn(page: Page, ms: number): Promise<{ drawn: number; refreshes: number }> {
	await page.evaluate(() => {
		const w = window as unknown as { refreshes: number; counting: number };
		w.refreshes = 0;
		w.counting = requestAnimationFrame(function next() {
			w.refreshes++;
			w.counting = requestAnimationFrame(next);
		});
	});
	const before = await drawings(page);
	await page.clock.runFor(ms);
	const refreshes = await page.evaluate(() => {
		const w = window as unknown as { refreshes: number; counting: number };
		cancelAnimationFrame(w.counting);
		return w.refreshes;
	});
	return { drawn: (await drawings(page)) - before, refreshes };
}

/** Changes the theme without opening the page again, as sunset does. */
export async function changeTheme(page: Page, theme: 'day' | 'evening') {
	await page.evaluate((theme) => {
		const link = document.createElement('a');
		link.href = `?theme=${theme}`;
		document.body.append(link);
		link.click();
		link.remove();
	}, theme);
	// The time may be standing still, and going to another address takes a moment of it.
	await expect(async () => {
		await page.clock.runFor(20);
		await expect(page.locator(`.hub.${theme}`)).toBeVisible({ timeout: 100 });
	}).toPass({ timeout: 5000 });
}

/** Nothing is drawn as time passes, but a change of theme shows, with one drawing. Another game gives its own canvas. */
export async function expectStill(page: Page, canvas = game(page)) {
	expect((await drawnIn(page, 3000)).drawn).toBe(0);
	const day = await pixels(canvas);
	const before = await drawings(page);
	await changeTheme(page, 'evening');
	await page.clock.runFor(100);
	const evening = await pixels(canvas);
	// Not toBe, which would print both pictures.
	expect(evening === day, 'the Evening theme shows').toBe(false);
	await changeTheme(page, 'day');
	await page.clock.runFor(100);
	expect((await pixels(canvas)) === day, 'and the Day theme again, with nothing moved').toBe(true);
	expect((await drawings(page)) - before).toBe(2);
	expect((await drawnIn(page, 3000)).drawn).toBe(0);
}
