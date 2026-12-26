// Plays Family Wars (AB#198) at the wall, for the tests. With every random number the same, the landscape, the wind
// (none) and who throws first (the player on the right) are the same each game, so a throw found here to hit does so on
// the screen too.
import { expect, type Page } from '@playwright/test';
import { letGo, newGame, step, type Pull, type Side } from '../src/lib/family-wars.ts';

const HALF = () => 0.5;

export const choice = (page: Page, name: string) =>
	page.getByRole('group', { name: 'Players' }).getByRole('button', { name });
export const wars = (page: Page) => page.getByRole('region', { name: 'Family Wars' });
export const player = (page: Page, name: string) => wars(page).getByRole('group', { name, exact: true });
export const says = (page: Page) => wars(page).getByRole('status');
export const picture = (page: Page) => page.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());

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
export function pullThatHits(turn: Side): { x: number; y: number } {
	for (let across = 100; across <= 210; across += 5) {
		const to = { x: turn === 0 ? -across : across, y: across };
		const pull: Pull = { from: { x: 0, y: 0 }, to };
		const game = newGame(HALF);
		game.turn = turn;
		letGo(game, pull);
		while (game.phase === 'fly') step(game, HALF);
		if (game.landing === 'hit') return to;
	}
	throw new Error('No pull hits');
}
