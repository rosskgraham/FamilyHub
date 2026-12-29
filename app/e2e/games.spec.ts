import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { HEATING_URL, NOW } from '../playwright.config.ts';
import { targetTimeFor } from '../src/lib/server/games/clock.ts';
import { drawFor, solutionFor } from '../src/lib/server/games/numbers.ts';
import { wordFor } from '../src/lib/server/games/today.ts';
import { dayKey } from '../src/lib/time.ts';
import * as snake from './snake.ts';
import {
	choice,
	countDrawings,
	drawnIn,
	expectStill,
	fixRandom,
	food,
	game,
	picture,
	player,
	pullBack,
	pullThatHits,
	says,
	startWars,
	wars
} from './family-wars.ts';

// These run in order: they play the sample's games, which changes them. The sample starts with Ross solved in three,
// Maya in four, Leo two goes in and Sam not played.
test.describe.configure({ mode: 'serial' });

const answers = readFileSync(new URL('../src/lib/server/games/words/answers.txt', import.meta.url), 'utf8')
	.split(/\r?\n/)
	.filter(Boolean);
const ANSWER = wordFor(dayKey(new Date(NOW)), answers);
// Allowed words that aren't today's answer.
const MISSES = ['tiger', 'beach', 'plant', 'house', 'water', 'green', 'smile'].filter((w) => w !== ANSWER);

const has = (html: string, word: string) => new RegExp(`\\b${word}\\b`, 'i').test(html);

test.beforeEach(async ({ page }) => {
	// The time runs on from NOW, so the Hub can go back to Today when it's left alone.
	await page.clock.install({ time: new Date(NOW) });
	// Counts the chimes: each one makes an AudioContext.
	await page.addInitScript(() => {
		const w = window as unknown as { chimes: number; AudioContext: typeof AudioContext };
		w.chimes = 0;
		const Real = w.AudioContext;
		w.AudioContext = class extends Real {
			constructor() {
				super();
				w.chimes++;
			}
		};
	});
});

async function typeWord(page: Page, word: string) {
	const keys = page.getByRole('group', { name: 'Letters' });
	for (const letter of word) await keys.getByRole('button', { name: letter, exact: true }).click();
}

const check = (page: Page) => page.getByRole('button', { name: 'Check' }).click();
const card = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

/**
 * Taps on a game's ending everywhere but its button: its title, its card, and the dimmed screen around it. None of
 * them closes it (AB#133), so a child still tapping can't lose what it shows.
 */
async function strayTaps(page: Page, end: Locator) {
	await end.getByRole('heading', { level: 2 }).click();
	await end.getByRole('list', { name: 'Everyone today' }).click();
	await page.mouse.click(20, 1060);
	await page.mouse.click(1900, 540);
	await expect(end).toBeVisible();
}

// The front page (AB#113). On the sample's day, Wednesday 28 October, this week has Maya with three Words and a
// Number, Leo and Sam with two Words each, and Ross with today's Word. Leo was the closest at Stop the clock on Monday
// and Maya on Tuesday, when Maya had the best score at Snake too. Last week Maya solved three Words and was Sunday's closest.
const gameCard = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) });
const leaderboard = (page: Page) => page.getByRole('list', { name: 'Leaderboard' }).getByRole('listitem');

test('the Games tab opens the front page: the games, who’s played today, and this week’s leaderboard', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await expect(page.getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('aria-current', 'page');

	// Ross, Maya and Leo have started or finished each game today; Sam hasn't played any.
	for (const game of ['Word of the day', 'Number of the day', 'Stop the clock', 'Snake']) {
		const card = gameCard(page, game);
		await expect(card).toContainText('3 of 4 played today');
		for (const name of ['Ross', 'Maya', 'Leo']) await expect(card.getByTitle(name, { exact: true })).toBeVisible();
		await expect(card.getByTitle('Sam: not yet')).toBeVisible();
	}
	await expect(page.locator('.front .game .name')).toHaveText([
		'Word of the day',
		'Number of the day',
		'Stop the clock',
		'Snake',
		'Family Wars'
	]);
	// Family Wars is just for fun, so it doesn't say who's played (AB#198).
	await expect(gameCard(page, 'Family Wars')).toHaveText(
		/^\s*Family Wars\s*Two players · play any time, just for fun\s*$/
	);
	// Each game's name is on one line.
	for (const name of await page.locator('.front .game .name').all())
		expect((await name.boundingBox())!.height).toBeLessThan(50);

	await expect(page.getByText('Mon 26 Oct – Sun 1 Nov')).toBeVisible();
	await expect(leaderboard(page)).toHaveText([
		/^\s*1st\s*M\s*Maya\s*Word 3 · Number 1 · Clock 1 · Snake 1 · 6 days in a row\s*6 wins\s*$/,
		/^\s*2nd\s*L\s*Leo\s*Word 2 · Number 0 · Clock 1 · Snake 0 · 6 days in a row\s*3 wins\s*$/,
		/^\s*3rd\s*S\s*Sam\s*Word 2 · Number 0 · Clock 0 · Snake 0 · 3 days in a row\s*2 wins\s*$/,
		/^\s*4th\s*R\s*Ross\s*Word 1 · Number 0 · Clock 0 · Snake 0\s*1 win\s*$/
	]);
	await expect(page.getByText('Last week: Maya won, with 4 wins')).toBeVisible();
	await expect(page.getByText('today’s Clock and Snake wins are added at midnight')).toBeVisible();
	// Each Member's wins are on one line, with room for the most there could be.
	const detail = page.locator('.front .detail').first();
	expect((await detail.boundingBox())!.height).toBeLessThan(35);
	const longest = 'Word 7 · Number 7 · Clock 7 · Snake 7 · 365 days in a row';
	expect(
		await detail.evaluate((el, longest) => {
			const now = el.textContent;
			el.textContent = longest;
			const { height } = el.getBoundingClientRect();
			el.textContent = now;
			return height;
		}, longest)
	).toBeLessThan(35);
	// Everything fits: each game's card holds what's in it, and none runs off the panel.
	for (const box of await page.locator('.front .games, .front .game, .front .week, .front .week li').all()) {
		expect(await box.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(
			true
		);
	}

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-front.png');
	await page.goto('/games?theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-front-evening.png');
});

test('a game card opens its Who’s playing, and All games goes back', async ({ page }) => {
	for (const [game, path] of [
		['Word of the day', /\/games\/word$/],
		['Number of the day', /\/games\/numbers$/],
		['Stop the clock', /\/games\/clock$/]
	] as const) {
		await page.goto('/games');
		await gameCard(page, game).click();
		await expect(page).toHaveURL(path);
		await expect(page.getByRole('heading', { name: "Who's playing?" })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('aria-current', 'page');
		await page.getByRole('link', { name: 'All games' }).click();
		await expect(page).toHaveURL(/\/games$/);
	}
	// Whichever game was opened last, the Games tab opens the front page.
	await page.goto('/games/numbers');
	await page.goto('/');
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await expect(page.getByRole('list', { name: 'Leaderboard' })).toBeVisible();
});

test('Word of the day’s Who’s playing has a card for each Member', async ({ page }) => {
	await page.goto('/games/word');
	await expect(page.getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByRole('listitem')).toHaveText([/Ross/, /Sam/, /Maya/, /Leo/, /Guest/]);
	await expect(card(page, 'Ross')).toContainText('Got it in 3');
	await expect(card(page, 'Sam')).toContainText('Not played yet');
	await expect(card(page, 'Leo')).toContainText('2 of 6 goes so far');
	// Streaks show from two days: Ross is only on his first.
	await expect(card(page, 'Maya')).toContainText('6 days in a row');
	await expect(card(page, 'Sam')).toContainText('3 days in a row');
	await expect(card(page, 'Leo')).toContainText('4 days in a row');
	await expect(card(page, 'Ross')).not.toContainText('in a row');
	await expect(page.getByRole('img', { name: 'Maya: Got it in 4' })).toBeVisible();

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games.png');
	await page.goto('/games/word?theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-evening.png');
});

test('no spoilers: the word isn’t sent to the screen until a game is finished', async ({ page, request }) => {
	for (const path of [
		'/games',
		'/games/__data.json',
		'/games/word',
		'/games/word/leo',
		'/games/word/__data.json',
		'/games/word/leo/__data.json'
	]) {
		const html = await (await request.get(path)).text();
		expect(has(html, ANSWER), path).toBe(false);
	}
	await page.goto('/games/word');
	await expect(card(page, 'Ross').getByRole('link')).toHaveCount(0);
});

test('a game carries on where it was left, and the keyboard shows the letters tried', async ({ page }) => {
	await page.goto('/games/word');
	await card(page, 'Leo')
		.getByRole('link', { name: /Carry on/ })
		.click();
	await expect(page).toHaveURL(/\/games\/word\/leo$/);
	await expect(page.getByRole('link', { name: 'Games' })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByText('Go 3 of 6')).toBeVisible();
	await expect(page.getByLabel('Go 1')).toHaveText(/^\s*s\s*t\s*o\s*r\s*m\s*$/i);

	await typeWord(page, 'pla');
	await expect(page.getByLabel('Go 3')).toHaveText(/^\s*p\s*l\s*a\s*$/i);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-playing.png');
	await page.goto('/games/word/leo?theme=evening');
	await typeWord(page, 'pla');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-playing-evening.png');
});

test('typing fills the row, Delete takes a letter off, and a short or unknown word uses no go', async ({ page }) => {
	await page.goto('/games/word/leo');
	await typeWord(page, 'plan');
	await page.getByRole('button', { name: 'Delete a letter' }).click();
	await expect(page.getByLabel('Go 3')).toHaveText(/^\s*p\s*l\s*a\s*$/i);

	await check(page);
	await expect(page.getByRole('alert')).toHaveText('Five letters needed');

	await typeWord(page, 'zx');
	await check(page);
	await expect(page.getByRole('alert')).toHaveText('That isn’t a word the Hub knows');
	await expect(page.getByText('Go 3 of 6')).toBeVisible();

	await page.reload();
	await expect(page.getByText('Go 3 of 6')).toBeVisible();
	await expect(page.getByLabel('Go 3')).toHaveText(/^\s*$/);
});

test('solving the word ends the game, and the Games Section shows only its colours', async ({ page }) => {
	await page.goto('/games/word');
	await card(page, 'Sam').getByRole('link', { name: /Play/ }).click();
	await typeWord(page, MISSES[0]!);
	await check(page);
	await expect(page.getByText('Go 2 of 6')).toBeVisible();
	await typeWord(page, ANSWER);
	await check(page);

	// The celebration: the chime, Sam's goes and streak, and everyone's results, with no letters.
	const end = page.getByRole('alertdialog', { name: 'You got it, Sam!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(1);
	await expect(end).toContainText('In 2 goes. That’s 4 days in a row.');
	await expect(end.getByRole('list', { name: 'Everyone today' }).getByRole('listitem')).toHaveText([
		/^R\s*Got it in 3$/,
		/^S\s*Got it in 2$/,
		/^M\s*Got it in 4$/,
		/^L\s*2 of 6 goes so far$/
	]);
	expect(has(await end.innerHTML(), ANSWER)).toBe(false);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-celebration.png');
	await strayTaps(page, end);

	// It closes by itself, as the Chores celebration does, and hides the word again.
	await page.clock.fastForward('00:06');
	await expect(page).toHaveURL(/\/games\/word$/);
	await expect(card(page, 'Sam')).toContainText('Got it in 2');
	await expect(card(page, 'Sam')).toContainText('4 days in a row');
	await expect(page.getByRole('img', { name: 'Sam: Got it in 2' })).toBeVisible();
	expect(has(await page.content(), ANSWER)).toBe(false);

	await page.goto('/games/word/sam');
	await expect(page).toHaveURL(/\/games\/word$/);
});

test('Stop for now keeps the game', async ({ page }) => {
	await page.goto('/games/word/leo');
	await typeWord(page, MISSES[1]!);
	await check(page);
	await expect(page.getByText('Go 4 of 6')).toBeVisible();
	await page.getByRole('link', { name: 'Stop for now' }).click();
	await expect(page).toHaveURL(/\/games\/word$/);
	await expect(card(page, 'Leo')).toContainText('3 of 6 goes so far');
});

test('the Hub going back to Today keeps the game', async ({ page }) => {
	await page.goto('/games/word/leo');
	await typeWord(page, MISSES[2]!);
	await check(page);
	await expect(page.getByText('Go 5 of 6')).toBeVisible();
	await page.clock.fastForward('01:50');
	await page.clock.fastForward('00:15');
	await expect(page).toHaveURL(/\/$/);
	await page.goto('/games/word');
	await expect(card(page, 'Leo')).toContainText('4 of 6 goes so far');
});

test('six goes without the word ends the game and shows the word, and a stray tap doesn’t close it', async ({
	page
}) => {
	await page.goto('/games/word/leo');
	await typeWord(page, MISSES[3]!);
	await check(page);
	await expect(page.getByText('Go 6 of 6')).toBeVisible();
	const keys = (await page.getByRole('group', { name: 'Letters' }).boundingBox())!;
	const checkButton = (await page.getByRole('button', { name: 'Check' }).boundingBox())!;
	await typeWord(page, MISSES[4]!);
	// A double tap on Check: the second tap lands on the ending, as the Pi answers in well under a second.
	const onCheck = [checkButton.x + checkButton.width / 2, checkButton.y + checkButton.height / 2] as const;
	await page.mouse.click(...onCheck);
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.mouse.click(...onCheck);

	// A kind ending: the word, and the streak carries on. No chime for a word not found.
	const end = page.getByRole('alertdialog', { name: `The word was ${ANSWER.toUpperCase()}` });
	await expect(end).toBeVisible();
	await expect(end).toContainText('Good try! Your streak carries on: 5 days in a row.');
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(0);

	// A child still tapping the keyboard (AB#133): where the keyboard was, and anywhere else but OK, leaves it open.
	await page.mouse.click(keys.x + keys.width / 2, keys.y + keys.height / 2);
	await page.mouse.click(keys.x + 40, keys.y + keys.height - 20);
	await strayTaps(page, end);

	// Long past the Chores celebration's 6 seconds, it's still there to read.
	await page.clock.fastForward('00:12');
	await expect(end).toBeVisible();
	await expect(page).toHaveURL(/\/games\/word\/leo$/);
	await end.getByRole('button', { name: 'OK' }).click();
	await expect(card(page, 'Leo')).toContainText('Not this time');
	await expect(card(page, 'Leo')).toContainText('5 days in a row');
	expect(has(await page.content(), ANSWER)).toBe(false);
});

test('the celebration in the Evening theme, closed with Nice one!', async ({ page }) => {
	// The heating tests' Hub has its own sample games, where Sam hasn't played yet.
	await page.goto(`${HEATING_URL}/games/word/sam?theme=evening`);
	await typeWord(page, ANSWER);
	await check(page);
	const end = page.getByRole('alertdialog', { name: 'You got it, Sam!' });
	await expect(end).toContainText('In 1 go. That’s 4 days in a row.');
	// The heating tests change this Hub's target while they run, so the header's heating is hidden.
	await page.addStyleTag({ content: '.heating { visibility: hidden; }' });
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-celebration-evening.png');
	await strayTaps(page, end);
	await end.getByRole('button', { name: 'Nice one!' }).click();
	await expect(page).toHaveURL(/\/games\/word(\?theme=evening)?$/);
	await expect(card(page, 'Sam')).toContainText('Got it in 1');
});

test('a missed word stays 15 seconds by itself, then closes', async ({ page }) => {
	// The heating tests' Hub has its own sample games, where Leo is two goes in.
	await page.goto(`${HEATING_URL}/games/word/leo`);
	for (const [i, word] of MISSES.slice(0, 4).entries()) {
		await typeWord(page, word);
		await check(page);
		await expect(page.getByText(`Go ${4 + i} of 6`).or(page.getByRole('alertdialog'))).toBeVisible();
	}
	const end = page.getByRole('alertdialog', { name: `The word was ${ANSWER.toUpperCase()}` });
	await expect(end).toBeVisible();
	await page.clock.fastForward('00:13');
	await expect(end).toBeVisible();
	await page.clock.fastForward('00:02');
	await expect(page).toHaveURL(/\/games\/word$/);
	await expect(card(page, 'Leo')).toContainText('Not this time');
	expect(has(await page.content(), ANSWER)).toBe(false);
});

// Number of the day (AB#91). On the sample's day the draw is 100, 50, 8, 4, 3 and 3, with 424 to reach. Maya got it,
// Ross finished on 108, 316 away, Leo is two steps in (3 + 3 and 100 + 50) and Sam hasn't played.
const numbers = (page: Page) => page.getByRole('group', { name: 'Numbers left' });
// The nth tile with that number, as a number can be there twice.
const tapNumber = (page: Page, n: number, nth = 0) =>
	numbers(page)
		.getByRole('button', { name: String(n), exact: true })
		.nth(nth)
		.click();
const tapSign = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const steps = (page: Page) => page.getByRole('list', { name: 'Steps so far' }).getByRole('listitem');

// A step's answer is chosen ready for the next step (AB#176), so a number already chosen isn't tapped again.
const choose = async (page: Page, n: number, nth = 0) => {
	const tile = numbers(page)
		.getByRole('button', { name: String(n), exact: true })
		.nth(nth);
	if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click();
};

async function step(page: Page, a: number, sign: string, b: number) {
	await choose(page, a);
	await tapSign(page, sign);
	await tapNumber(page, b);
}

test('Number of the day: its Who’s playing shows its cards', async ({ page }) => {
	await page.goto('/games/numbers');
	await expect(page.getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('aria-current', 'page');

	await expect(page.getByRole('listitem')).toHaveText([/Ross/, /Sam/, /Maya/, /Leo/, /Guest/]);
	await expect(card(page, 'Maya')).toContainText('Got it');
	await expect(card(page, 'Ross')).toContainText('316 away');
	await expect(card(page, 'Leo')).toContainText('2 steps so far');
	await expect(card(page, 'Sam')).toContainText('Not played yet');
	// Number of the day's own streaks (AB#92): Ross is only on his first.
	await expect(card(page, 'Maya')).toContainText('3 days in a row');
	await expect(card(page, 'Leo')).toContainText('5 days in a row');
	await expect(card(page, 'Sam')).toContainText('3 days in a row');
	await expect(card(page, 'Ross')).not.toContainText('in a row');
	// A finished game can't be opened, and its card shows only how close it got.
	await expect(card(page, 'Maya').getByRole('link')).toHaveCount(0);
	await expect(card(page, 'Ross')).not.toContainText('108');

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers.png');
	await page.goto('/games/numbers?theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-evening.png');
});

// A page's own data from SvelteKit's __data.json, where values point to each other by their place in one array.
function pageData(body: { nodes: { data?: unknown[] }[] }): unknown {
	const data = body.nodes.at(-1)!.data!;
	const at = (i: number): unknown => {
		if (i < 0) return undefined;
		const value = data[i];
		if (Array.isArray(value)) return value.map(at);
		if (value && typeof value === 'object')
			return Object.fromEntries(Object.entries(value).map(([key, j]) => [key, at(j as number)]));
		return value;
	};
	return at(0);
}

test('Number of the day: no way to reach the target is sent before a game is finished', async ({ request }) => {
	// The solver's way is 50 + 3 = 53, then 53 × 8, and nobody still playing has made 53 themselves.
	for (const path of [
		'/games/numbers/__data.json',
		'/games/numbers/leo/__data.json',
		'/games/numbers/sam/__data.json'
	]) {
		const data = JSON.stringify(pageData(await (await request.get(path)).json()));
		expect(data, path).not.toMatch(/\b53\b/);
		expect(data, path).not.toMatch(/"(solution|way)"/i);
	}
	const leo = JSON.stringify(pageData(await (await request.get('/games/numbers/leo/__data.json')).json()));
	expect(leo).toContain('"numbers":[8,4,6,150]');
});

test('Number of the day: steps, refused steps, Undo and Start again', async ({ page }) => {
	await page.goto('/games/numbers');
	await card(page, 'Sam').getByRole('link', { name: /Play/ }).click();
	await expect(page).toHaveURL(/\/games\/numbers\/sam$/);
	await expect(page.getByLabel('Target', { exact: true })).toHaveText('424');
	await expect(numbers(page).getByRole('button')).toHaveText(['100', '50', '8', '4', '3', '3']);
	await expect(page.getByText('Closest so far: 100, which is 324 away')).toBeVisible();

	// Every tap target is at least as big as Word of the day's keys, 100 by 104.
	for (const button of await page.locator('.numbers button, .buttons button').all()) {
		const box = (await button.boundingBox())!;
		expect(box.width).toBeGreaterThanOrEqual(100);
		expect(box.height).toBeGreaterThanOrEqual(104);
	}

	await step(page, 50, 'Add', 3);
	await expect(steps(page)).toHaveText(['50 + 3 = 53']);
	await expect(numbers(page).getByRole('button')).toHaveText(['100', '8', '4', '3', '53']);
	await expect(page.getByText('1 step so far')).toBeVisible();

	// The answer is chosen ready for the next step (AB#176), and the bar says what's next.
	const answer = numbers(page).getByRole('button', { name: '53' });
	await expect(answer).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('alert')).toHaveText('Now tap a sign');
	// Tapping the chosen answer puts it down, and tapping another number chooses that one instead.
	await tapNumber(page, 53);
	await expect(answer).toHaveAttribute('aria-pressed', 'false');
	await tapNumber(page, 53);
	await tapNumber(page, 8);
	await expect(answer).toHaveAttribute('aria-pressed', 'false');
	await expect(numbers(page).getByRole('button', { name: '8' })).toHaveAttribute('aria-pressed', 'true');
	await tapNumber(page, 8);

	await step(page, 3, 'Take away', 8);
	await expect(page.getByRole('alert')).toHaveText('That would be less than nothing');
	await step(page, 8, 'Divide', 3);
	await expect(page.getByRole('alert')).toHaveText('That gives a fraction');
	// A refused step leaves nothing chosen.
	await expect(numbers(page).getByRole('button', { pressed: true })).toHaveCount(0);
	await expect(numbers(page).getByRole('button')).toHaveText(['100', '8', '4', '3', '53']);

	await tapNumber(page, 53);
	await tapSign(page, 'Times');
	await expect(page.getByRole('alert')).toHaveText('Now tap a number');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-playing.png');

	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(steps(page)).toHaveCount(0);
	await expect(numbers(page).getByRole('button')).toHaveText(['100', '50', '8', '4', '3', '3']);
	// Undo leaves nothing chosen.
	await expect(numbers(page).getByRole('button', { pressed: true })).toHaveCount(0);
	await tapNumber(page, 3);
	await tapSign(page, 'Take away');
	await tapNumber(page, 3, 1);
	await expect(page.getByRole('alert')).toHaveText('That gives zero');

	await step(page, 100, 'Add', 8);
	await step(page, 108, 'Times', 4);
	await expect(steps(page)).toHaveText(['100 + 8 = 108', '108 × 4 = 432']);
	await page.getByRole('button', { name: 'Start again' }).click();
	await expect(steps(page)).toHaveCount(0);
	await expect(numbers(page).getByRole('button')).toHaveText(['100', '50', '8', '4', '3', '3']);
	// Start again leaves nothing chosen.
	await expect(numbers(page).getByRole('button', { pressed: true })).toHaveCount(0);

	await page.goto('/games/numbers/sam?theme=evening');
	await tapNumber(page, 100);
	await tapSign(page, 'Add');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-playing-evening.png');
});

test('Number of the day: nothing is chosen when the answer is the only number left', async ({ page }) => {
	// Leo is two steps in, with 8, 4, 6 and 150 left.
	await page.goto('/games/numbers/leo');
	await expect(numbers(page).getByRole('button')).toHaveText(['8', '4', '6', '150']);
	await step(page, 8, 'Add', 4);
	await expect(numbers(page).getByRole('button', { name: '12' })).toHaveAttribute('aria-pressed', 'true');
	await step(page, 12, 'Add', 6);
	await step(page, 18, 'Add', 150);
	await expect(numbers(page).getByRole('button')).toHaveText(['168']);
	await expect(numbers(page).getByRole('button', { pressed: true })).toHaveCount(0);
	await expect(page.getByRole('alert')).toHaveText('Tap a number');
	// Leo's game is shared with the tests after this one, so put it back as it was.
	for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo' }).click();
	await expect(steps(page)).toHaveText(['3 + 3 = 6', '100 + 50 = 150']);
});

test('Number of the day: Stop for now keeps the steps, and Finish with… ends it so many away', async ({ page }) => {
	await page.goto('/games/numbers/sam');
	await expect(page.getByText('No steps yet · 3 days in a row')).toBeVisible();
	await step(page, 100, 'Times', 4);
	await expect(steps(page)).toHaveText(['100 × 4 = 400']);
	await page.getByRole('link', { name: 'Stop for now' }).click();
	await expect(page).toHaveURL(/\/games\/numbers$/);
	await expect(card(page, 'Sam')).toContainText('1 step so far');

	// The steps come back from the Hub's database, not the page.
	await page.reload();
	await card(page, 'Sam')
		.getByRole('link', { name: /Carry on/ })
		.click();
	await expect(steps(page)).toHaveText(['100 × 4 = 400']);

	await page.getByRole('button', { name: 'Finish with…' }).click();
	await expect(page.getByRole('alert')).toHaveText('Which number are you finishing with?');
	await tapNumber(page, 400);

	// The quieter ending (AB#92): no chime or stars, how close it was, one way to do it, and everyone's results.
	const end = page.getByRole('alertdialog', { name: 'So close, Sam!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(0);
	await expect(end).toContainText('Finished with 400, 24 away. That’s 4 days in a row.');
	await expect(end.getByRole('list', { name: 'Your steps' }).getByRole('listitem')).toHaveText([
		'100 × 4 = 400',
		'Finished with 400'
	]);
	await expect(end.getByRole('list', { name: 'One way to do it' }).getByRole('listitem')).toHaveText([
		'50 + 3 = 53',
		'53 × 8 = 424'
	]);
	await expect(end.getByRole('list', { name: 'Everyone today' }).getByRole('listitem')).toHaveText([
		/^R\s*316 away$/,
		/^S\s*24 away$/,
		/^M\s*Got it$/,
		/^L\s*Not yet$/
	]);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-close.png');
	await strayTaps(page, end);

	// It closes by itself, and the way to do it goes with it.
	await page.clock.fastForward('00:12');
	await expect(page).toHaveURL(/\/games\/numbers$/);
	await expect(card(page, 'Sam')).toContainText('24 away');
	await expect(card(page, 'Sam')).toContainText('4 days in a row');
	await expect(card(page, 'Sam').getByRole('link')).toHaveCount(0);
	expect(await page.content()).not.toContain('53 × 8');

	// A finished game can't be played again that day.
	await page.goto('/games/numbers/sam');
	await expect(page).toHaveURL(/\/games\/numbers$/);
});

test('Number of the day: making the target ends the game with a celebration', async ({ page }) => {
	await page.goto('/games/numbers/leo');
	await expect(page.getByText('2 steps so far · 5 days in a row')).toBeVisible();
	await expect(steps(page)).toHaveText(['3 + 3 = 6', '100 + 50 = 150']);
	await page.getByRole('button', { name: 'Start again' }).click();
	await step(page, 50, 'Add', 3);
	await step(page, 53, 'Times', 8);

	const end = page.getByRole('alertdialog', { name: 'You got it, Leo!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(1);
	await expect(end).toContainText('424 in 2 steps. That’s 6 days in a row.');
	await expect(end.getByRole('list', { name: 'Your steps' }).getByRole('listitem')).toHaveText([
		'50 + 3 = 53',
		'53 × 8 = 424'
	]);
	await expect(end.getByRole('list', { name: 'One way to do it' }).getByRole('listitem')).toHaveCount(2);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-celebration.png');
	await strayTaps(page, end);

	await end.getByRole('button', { name: 'Nice one!' }).click();
	await expect(page).toHaveURL(/\/games\/numbers$/);
	await expect(card(page, 'Leo')).toContainText('Got it');
	await expect(card(page, 'Leo')).toContainText('6 days in a row');
	await expect(card(page, 'Leo').getByRole('link')).toHaveCount(0);
	expect(await page.content()).not.toContain('53 × 8');
});

test('Number of the day: the celebration in the Evening theme', async ({ page }) => {
	// The heating tests' Hub has its own sample games, where Sam hasn't played Number of the day yet.
	await page.goto(`${HEATING_URL}/games/numbers/sam?theme=evening`);
	await step(page, 50, 'Add', 3);
	await step(page, 53, 'Times', 8);
	await expect(page.getByRole('alertdialog', { name: 'You got it, Sam!' })).toBeVisible();
	// The heating tests change this Hub's target while they run, so the header's heating is hidden.
	await page.addStyleTag({ content: '.heating { visibility: hidden; }' });
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-numbers-celebration-evening.png');
});

// A guest's practice game (AB#114). With the time pinned, a guest always gets the same earlier day, and nothing a guest
// does is kept, so these leave the sample's games as they were.
const SIGNS: Record<string, string> = { '+': 'Add', '−': 'Take away', '×': 'Times', '÷': 'Divide' };

/** The practice day on a guest's page, from "The word from Tuesday 17 November" (this year, so no year shown). */
async function practiceDay(page: Page, game: 'word' | 'numbers') {
	const text = (await page.getByText(new RegExp(`^The ${game} from `)).textContent())!;
	const [, date] = /from (\w+ \d+ \w+)/.exec(text)!;
	return new Date(`${date} 2026 12:00 UTC`).toISOString().slice(0, 10);
}

async function guestStep(page: Page, a: number, op: string, b: number) {
	await choose(page, a);
	await tapSign(page, SIGNS[op]!);
	await tapNumber(page, b, a === b ? 1 : 0);
}

/** What the four pages say about who has played, as text, without the header's clock. */
async function playedSnapshot(page: Page) {
	const seen: string[] = [];
	for (const path of ['/games', '/games/word', '/games/numbers', '/games/clock', '/games/snake']) {
		await page.goto(path);
		seen.push(await page.locator('main').innerText());
	}
	return seen;
}

test('each game’s Who’s playing has a Guest card after the Members’', async ({ page }) => {
	for (const [path, line] of [
		['/games/word', 'A practice word from an earlier day. Not kept.'],
		['/games/numbers', 'Practice numbers from an earlier day. Not kept.'],
		['/games/clock', 'Practice with a time from an earlier day. Not kept.']
	] as const) {
		await page.goto(path);
		const guest = page.getByRole('listitem').last();
		await expect(guest).toContainText('G');
		await expect(guest).toContainText('Guest');
		await expect(guest).toContainText(line);
		await expect(guest.getByRole('link')).toHaveAttribute('href', `${path}/guest`);
		await expect(guest).toContainText('Play');
	}
});

test('a guest’s page shows the practice day and its puzzle, and sends no answer', async ({ page, request }) => {
	await page.goto('/games/word/guest');
	await expect(page.getByRole('heading', { name: 'Guest’s practice word' })).toBeVisible();
	await expect(page.getByText(/^The word from \w+day \d+ \w+ · go 1 of 6 · not kept$/)).toBeVisible();
	const day = await practiceDay(page, 'word');
	expect(day >= '2026-01-01' && day < '2026-10-28').toBe(true);
	const word = wordFor(day, answers);
	for (const path of ['/games/word/guest', '/games/word/guest/__data.json']) {
		expect(has(await (await request.get(path)).text(), word), path).toBe(false);
	}

	await page.goto('/games/numbers/guest');
	await expect(page.getByRole('heading', { name: 'Guest’s practice numbers' })).toBeVisible();
	await expect(page.getByText(/^The numbers from \w+day \d+ \w+ · not kept$/)).toBeVisible();
	const numbersDay = await practiceDay(page, 'numbers');
	const { numbers: drawn, target } = drawFor(numbersDay);
	await expect(page.getByText('Target', { exact: true }).locator('xpath=following-sibling::*[1]')).toHaveText(
		String(target)
	);
	await expect(numbers(page).getByRole('button')).toHaveText(drawn.map(String));
	const body = JSON.stringify(pageData(await (await request.get('/games/numbers/guest/__data.json')).json()));
	expect(body).not.toMatch(/"(solution|way)"/i);
});

test('the practice API refuses today, a later day and a day before the games began', async ({ request }) => {
	const today = '2026-10-28';
	for (const day of [today, '2026-10-29', '2027-03-01', '2025-12-31', 'today', null]) {
		const go = await request.post('/api/games/word/guest', { data: { day, goes: [], word: 'plant' } });
		expect(go.status(), String(day)).toBe(400);
		expect(has(await go.text(), wordFor(today, answers))).toBe(false);
		const move = await request.post('/api/games/numbers/guest', { data: { day, steps: [], kind: 'undo' } });
		expect(move.status(), String(day)).toBe(400);
		expect(await move.text()).not.toMatch(/solution/);
	}
	// A practice day is fine, and sends the word only once the game is over.
	const day = '2026-10-27';
	const word = wordFor(day, answers);
	const miss = MISSES.find((w) => w !== word)!;
	const going = await request.post('/api/games/word/guest', { data: { day, goes: [], word: miss } });
	expect(going.status()).toBe(200);
	expect(has(await going.text(), word)).toBe(false);
	const over = await request.post('/api/games/word/guest', { data: { day, goes: [], word } });
	expect((await over.json()).end).toEqual({ answer: word });
	const move = await request.post('/api/games/numbers/guest', { data: { day, steps: [], kind: 'undo' } });
	expect(await move.text()).not.toMatch(/solution/);
	const finished = await request.post('/api/games/numbers/guest', {
		data: { day, steps: [], kind: 'finish', value: drawFor(day).numbers[0] }
	});
	expect((await finished.json()).end.solution).toEqual(solutionFor(day));
});

test('a guest solves the word: the celebration has no name, streak or Members’ results', async ({ page }) => {
	await page.goto('/games/word/guest');
	const day = await practiceDay(page, 'word');
	const word = wordFor(day, answers);
	const misses = MISSES.filter((w) => w !== word);
	await typeWord(page, misses[0]!);
	await check(page);
	await expect(page.getByText(/go 2 of 6 · not kept/)).toBeVisible();
	await typeWord(page, misses[1]!);
	await check(page);
	await expect(page.getByText(/go 3 of 6 · not kept/)).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-guest-play.png');

	await typeWord(page, word);
	await check(page);
	const end = page.getByRole('alertdialog', { name: 'You got it!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(1);
	await expect(end).toContainText('In 3 goes.');
	await expect(end).not.toContainText('in a row');
	await expect(end.getByRole('list', { name: 'Everyone today' })).toHaveCount(0);
	await end.getByRole('button', { name: 'Nice one!' }).click();
	await expect(page).toHaveURL(/\/games\/word$/);
});

test('a guest misses the word: the word, quietly, closing only by OK or after 15 seconds', async ({ page }) => {
	await page.goto('/games/word/guest');
	const day = await practiceDay(page, 'word');
	const word = wordFor(day, answers);
	for (const w of MISSES.filter((m) => m !== word).slice(0, 6)) {
		await typeWord(page, w);
		await check(page);
	}
	const end = page.getByRole('alertdialog', { name: `The word was ${word.toUpperCase()}` });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(0);
	await expect(end).toContainText('Good try!');
	await expect(end).not.toContainText('streak');
	await expect(end.getByRole('list', { name: 'Everyone today' })).toHaveCount(0);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-guest-missed.png');

	// Stray taps, on the title and the dimmed screen around it, leave it open, and so does a long wait.
	await end.getByRole('heading', { level: 2 }).click();
	await page.mouse.click(20, 1060);
	await expect(end).toBeVisible();
	await page.clock.fastForward('00:12');
	await expect(end).toBeVisible();
	await page.clock.fastForward('00:04');
	await expect(page).toHaveURL(/\/games\/word$/);
});

test('a guest makes the target in Number of the day: their steps beside one way, nothing of the Members’', async ({
	page
}) => {
	await page.goto('/games/numbers/guest');
	const day = await practiceDay(page, 'numbers');
	const way = solutionFor(day);
	for (const s of way) await guestStep(page, s.a, s.op, s.b);

	const end = page.getByRole('alertdialog', { name: 'You got it!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(1);
	await expect(end).toContainText(`${drawFor(day).target} in ${way.length} ${way.length === 1 ? 'step' : 'steps'}.`);
	await expect(end).not.toContainText('in a row');
	await expect(end).not.toContainText('Only');
	await expect(end.getByRole('list', { name: 'Everyone today' })).toHaveCount(0);
	const text = way.map((s) => `${s.a} ${s.op} ${s.b} = ${s.answer}`);
	await expect(end.getByRole('list', { name: 'Your steps' }).getByRole('listitem')).toHaveText(text);
	await expect(end.getByRole('list', { name: 'One way to do it' }).getByRole('listitem')).toHaveText(text);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-guest-numbers-celebration.png');
	await end.getByRole('button', { name: 'Nice one!' }).click();
	await expect(page).toHaveURL(/\/games\/numbers$/);
});

test('a guest finishes Number of the day away; refused steps, Undo and Start again work', async ({ page }) => {
	await page.goto('/games/numbers/guest');
	const day = await practiceDay(page, 'numbers');
	const { numbers: drawn, target } = drawFor(day);
	// A smaller number taken from a bigger isn't allowed when it's the other way round.
	const [small, big] = [Math.min(...drawn), Math.max(...drawn)];
	if (small !== big) {
		await guestStep(page, small, '−', big);
		await expect(page.getByRole('alert')).toHaveText('That would be less than nothing');
	}
	await guestStep(page, drawn[0]!, '+', drawn[1]!);
	await expect(steps(page)).toHaveCount(1);
	// The answer is chosen ready for the next step, as in a Member's game.
	await expect(numbers(page).getByRole('button', { pressed: true })).toHaveText([String(drawn[0]! + drawn[1]!)]);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(steps(page)).toHaveCount(0);
	await guestStep(page, drawn[0]!, '+', drawn[1]!);
	await page.getByRole('button', { name: 'Start again' }).click();
	await expect(steps(page)).toHaveCount(0);
	await expect(numbers(page).getByRole('button')).toHaveText(drawn.map(String));

	await page.getByRole('button', { name: 'Finish with…' }).click();
	await tapNumber(page, drawn[0]!);
	const end = page.getByRole('alertdialog', { name: 'So close!' });
	await expect(end).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { chimes: number }).chimes)).toBe(0);
	await expect(end).toContainText(`Finished with ${drawn[0]}, ${Math.abs(drawn[0]! - target)} away.`);
	await expect(end).not.toContainText('in a row');
	await expect(end).not.toContainText('Only');
	await expect(end.getByRole('list', { name: 'Everyone today' })).toHaveCount(0);
	await expect(end.getByRole('list', { name: 'Your steps' }).getByRole('listitem')).toHaveText([
		`Finished with ${drawn[0]}`
	]);
	await expect(end.getByRole('list', { name: 'One way to do it' }).getByRole('listitem')).toHaveCount(
		solutionFor(day).length
	);
	await end.getByRole('button', { name: 'Next time!' }).click();
	await expect(page).toHaveURL(/\/games\/numbers$/);
});

test('guests write nothing: the pages say the same before and after, for any number of guests', async ({ page }) => {
	const before = await playedSnapshot(page);

	for (let guest = 0; guest < 2; guest++) {
		await page.goto('/games/word');
		await page.getByRole('link', { name: /Guest/ }).click();
		await expect(page).toHaveURL(/\/games\/word\/guest$/);
		const day = await practiceDay(page, 'word');
		await expect(page.getByText(/go 1 of 6/)).toBeVisible();
		await typeWord(page, wordFor(day, answers));
		await check(page);
		await page.getByRole('alertdialog').getByRole('button', { name: 'Nice one!' }).click();

		await page.goto('/games/numbers');
		await page.getByRole('link', { name: /Guest/ }).click();
		await expect(page).toHaveURL(/\/games\/numbers\/guest$/);
		const numbersDay = await practiceDay(page, 'numbers');
		await page.getByRole('button', { name: 'Finish with…' }).click();
		await tapNumber(page, drawFor(numbersDay).numbers[0]!);
		await page.getByRole('alertdialog').getByRole('button', { name: 'Next time!' }).click();
	}

	expect(await playedSnapshot(page)).toEqual(before);
});

test('Stop drops a guest’s game, as does a reload or the Hub going back to Today; each guest starts fresh', async ({
	page
}) => {
	await page.goto('/games/word/guest');
	await typeWord(page, MISSES[0]!);
	await check(page);
	await expect(page.getByText(/go 2 of 6/)).toBeVisible();
	// The Hub checks for changes each minute, which mustn't change the puzzle or lose the goes.
	const label = await page.getByText(/^The word from/).textContent();
	await page.clock.fastForward('01:05');
	await expect(page.getByText(/^The word from/)).toHaveText(label!);
	await expect(page.getByText(/go 2 of 6/)).toBeVisible();

	await page.getByRole('link', { name: 'Stop', exact: true }).click();
	await expect(page).toHaveURL(/\/games\/word$/);
	await page.getByRole('link', { name: /Guest/ }).click();
	await expect(page.getByText(/go 1 of 6/)).toBeVisible();

	await typeWord(page, MISSES[0]!);
	await check(page);
	await expect(page.getByText(/go 2 of 6/)).toBeVisible();
	await page.reload();
	await expect(page.getByText(/go 1 of 6/)).toBeVisible();

	await typeWord(page, MISSES[0]!);
	await check(page);
	await expect(page.getByText(/go 2 of 6/)).toBeVisible();
	await page.clock.fastForward('01:50');
	await page.clock.fastForward('00:15');
	await expect(page).toHaveURL(/\/$/);
	await page.goto('/games/word/guest');
	await expect(page.getByText(/go 1 of 6/)).toBeVisible();
});

// Stop the clock (AB#132). In the sample, Maya's the closest today at 0.08 away, Ross finished 0.31 away, Leo has had one
// try, 0.59 early, and Sam hasn't played.
const TODAY = dayKey(new Date(NOW));
const TARGET = targetTimeFor(TODAY);
const SECOND = 1000;
const startButton = (page: Page) => page.getByRole('button', { name: 'Start', exact: true });
const stopButton = (page: Page) => page.getByRole('button', { name: 'Stop', exact: true });
const doneButton = (page: Page) => page.getByRole('button', { name: 'Done', exact: true });
const face = (page: Page) => page.getByRole('timer');
const tries = (page: Page) => page.getByRole('list', { name: 'Tries' }).getByRole('listitem');
const chimes = (page: Page) => page.evaluate(() => (window as unknown as { chimes: number }).chimes);

/** Opens a game of Stop the clock with the time standing still, so it moves only when a test moves it. */
async function openClock(page: Page, url: string) {
	await page.clock.resume();
	await page.goto(url);
	await expect(startButton(page)).toBeVisible();
	await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2 * SECOND);
}

// Moving between pages needs the time running again.
async function closeWithDone(page: Page) {
	await page.clock.resume();
	await doneButton(page).click();
	await expect(page).toHaveURL(/\/games\/clock$/);
}

/** A touch that goes down and, unless it's lifted, stays there. */
async function touchDown(page: Page, button: Locator) {
	const box = (await button.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
}

/** A whole try, stopped after so many milliseconds. */
async function tryFor(page: Page, ms: number) {
	await page.clock.runFor(SECOND);
	await startButton(page).click();
	await page.clock.runFor(ms);
	await stopButton(page).click();
	await expect(startButton(page).or(doneButton(page))).toBeVisible();
}

test('Stop the clock: its Who’s playing shows the target time and its cards', async ({ page }) => {
	await page.goto('/games/clock');
	await expect(page.getByText(`Today’s time is ${TARGET} seconds, the same for everyone.`)).toBeVisible();
	await expect(page.getByText('The closest at midnight gets the win.')).toBeVisible();
	await expect(page.getByRole('listitem')).toHaveText([/Ross/, /Sam/, /Maya/, /Leo/, /Guest/]);
	await expect(card(page, 'Ross')).toHaveText(/Finished today\s*0\.31 away/);
	await expect(card(page, 'Maya')).toHaveText(/Closest so far\s*4 days in a row\s*0\.08 away/);
	await expect(card(page, 'Leo')).toHaveText(/1 of 3 tries so far\s*5 days in a row\s*Carry on/);
	await expect(card(page, 'Sam')).toHaveText(/Not played yet\s*3 days in a row\s*Play/);
	for (const name of ['Ross', 'Maya']) await expect(card(page, name).getByRole('link')).toHaveCount(0);

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock.png');
	await page.goto('/games/clock?theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-evening.png');

	// A finished game can't be played again that day.
	await page.goto('/games/clock/maya');
	await expect(page).toHaveURL(/\/games\/clock$/);
});

test('Stop the clock: Start and Stop act on touch down, and the clock hides after 2 seconds', async ({ page }) => {
	await openClock(page, '/games/clock/sam');
	await expect(page.getByText(`Stop at ${TARGET} seconds`)).toBeVisible();
	await expect(page.getByText('Try 1 of 3 · 3 days in a row')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Stop for now' })).toBeVisible();

	// The finger is still down when the clock starts, and lifting it does nothing.
	await touchDown(page, startButton(page));
	await expect(stopButton(page)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Stop for now' })).toHaveCount(0);
	await page.clock.runFor(1500);
	await page.mouse.up();
	await expect(face(page)).toHaveText(/^1\.[45]$/);
	await page.clock.runFor(450);
	await expect(face(page)).toHaveText('1.9');
	await page.clock.runFor(100);
	await expect(face(page)).toHaveText('?.?');
	await page.clock.runFor(TARGET * SECOND - 590 - 2050);
	await expect(face(page)).toHaveText('?.?');
	await expect(page.getByRole('link', { name: 'Stop for now' })).toHaveCount(0);

	// So is it when the clock stops.
	await touchDown(page, stopButton(page));
	const time = (TARGET - 0.59).toFixed(2);
	await expect(face(page)).toHaveText(time);
	await expect(tries(page)).toHaveText([new RegExp(`^\\s*${time}\\s*0\\.59 early · best\\s*$`), 'Try 2', 'Try 3']);
	await page.clock.runFor(SECOND);
	await page.mouse.up();
	await expect(startButton(page)).toBeVisible();
	await expect(page.getByText('Try 2 of 3 · 4 days in a row')).toBeVisible();

	// The second try, with the clock hidden. Leaving the page drops it, so it isn't used up.
	await startButton(page).click();
	await page.clock.runFor(2.5 * SECOND);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-playing.png');
	await page.clock.resume();
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await page.clock.runFor(20 * SECOND);
	await page.goto('/games/clock');
	await expect(card(page, 'Sam')).toContainText('1 of 3 tries so far');

	await openClock(page, '/games/clock/sam?theme=evening');
	await startButton(page).click();
	await page.clock.runFor(2.5 * SECOND);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-playing-evening.png');
	await page.clock.resume();
	await page.reload();
	await expect(page.getByText('Try 2 of 3')).toBeVisible();
	await page.getByRole('link', { name: 'Stop for now' }).click();
	await expect(page).toHaveURL(/\/games\/clock(\?theme=evening)?$/);
});

test('Stop the clock: a try never stopped ends 5 seconds after the target time, and is used up', async ({ page }) => {
	await openClock(page, '/games/clock/sam');
	await startButton(page).click();
	await page.clock.runFor((TARGET + 5) * SECOND - 100);
	await expect(face(page)).toHaveText('?.?');
	await page.clock.runFor(200);
	await expect(face(page)).toHaveText(`${TARGET + 5}.00`);
	await expect(tries(page)).toHaveText([/0\.59 early · best/, /5\.00 late\s*$/, 'Try 3']);
	await page.clock.resume();
	await page.reload();
	await expect(page.getByText('Try 3 of 3')).toBeVisible();
});

test('Stop the clock: the ending for the closest so far, closed only by Done', async ({ page }) => {
	await openClock(page, '/games/clock/sam');
	// Near enough to the Hub's check each minute that it comes while the ending shows, which mustn't close it.
	const open = await page.evaluate(() => performance.now());
	await page.clock.runFor(Math.round((57 - TARGET) * SECOND - open));
	await startButton(page).click();
	await page.clock.runFor(TARGET * SECOND + 50);
	// A double tap: the second lands where Done now is.
	await stopButton(page).click();
	await expect(doneButton(page)).toBeVisible();
	await doneButton(page).click();

	await expect(face(page)).toHaveText(`${TARGET}.05`);
	await expect(page.getByRole('status')).toHaveText('Closest so far today!');
	await expect(page.locator('.burst .spark')).toHaveCount(12);
	expect(await chimes(page)).toBe(1);
	await expect(page.getByText('Finished today · 4 days in a row')).toBeVisible();
	await expect(tries(page)).toHaveText([/0\.59 early\s*$/, /5\.00 late\s*$/, /0\.05 late · best/]);
	await expect(page.getByRole('list', { name: 'Today' }).getByRole('listitem')).toHaveText([
		/Sam\s*0\.05 away · closest so far/,
		/Maya\s*0\.08 away\s*$/,
		/Ross\s*0\.31 away\s*$/,
		/Leo\s*0\.59 away\s*$/
	]);
	await expect(page.getByRole('link', { name: 'Stop for now' })).toHaveCount(0);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-ending.png');

	const checked = page.waitForResponse(/\/games\/clock\/sam\/__data\.json/);
	await page.clock.resume();
	await checked;
	// Time for the page to act on what it was sent.
	await page.waitForTimeout(500);
	await face(page).click();
	await page.getByRole('list', { name: 'Today' }).click();
	await page.mouse.click(960, 540);
	await expect(page.getByRole('status')).toHaveText('Closest so far today!');
	expect(await chimes(page)).toBe(1);

	await closeWithDone(page);
	await expect(card(page, 'Sam')).toHaveText(/Closest so far\s*4 days in a row\s*0\.05 away/);
	await expect(card(page, 'Maya')).toContainText('Finished today');
	await expect(card(page, 'Sam').getByRole('link')).toHaveCount(0);
});

test('Stop the clock: the ending for anyone else is quieter, and closes by itself', async ({ page }) => {
	await openClock(page, '/games/clock/leo');
	await tryFor(page, TARGET * SECOND - 200);
	await tryFor(page, TARGET * SECOND + 340);
	await expect(page.getByRole('status')).toHaveText('Your closest was 0.20 away');
	await expect(face(page)).toHaveText((TARGET - 0.2).toFixed(2));
	await expect(tries(page)).toHaveText([/0\.59 early\s*$/, /0\.20 early · best/, /0\.34 late\s*$/]);
	await expect(page.locator('.burst')).toHaveCount(0);
	expect(await chimes(page)).toBe(0);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-ending-quiet.png');
	await page.clock.runFor(11 * SECOND);
	await expect(doneButton(page)).toBeVisible();
	await page.clock.runFor(1.5 * SECOND);
	await page.clock.resume();
	await expect(page).toHaveURL(/\/games\/clock$/);
	await expect(card(page, 'Leo')).toHaveText(/Finished today\s*5 days in a row\s*0\.20 away/);
});

test('Stop the clock: a tie for the closest has the stars too, in the Evening theme', async ({ page }) => {
	// The heating tests' Hub has its own sample games, where Maya's 0.08 away and Sam hasn't played yet.
	await openClock(page, `${HEATING_URL}/games/clock/sam?theme=evening`);
	await tryFor(page, TARGET * SECOND + 1200);
	await tryFor(page, TARGET * SECOND - 80);
	await tryFor(page, TARGET * SECOND + 300);
	await expect(page.getByRole('status')).toHaveText('Closest so far today!');
	expect(await chimes(page)).toBe(1);
	await expect(page.getByRole('list', { name: 'Today' }).getByRole('listitem')).toHaveText([
		/Sam\s*0\.08 away · closest so far/,
		/Maya\s*0\.08 away · closest so far/,
		/Ross/,
		/Leo/
	]);
	// The heating tests change this Hub's target while they run, so the header's heating is hidden.
	await page.addStyleTag({ content: '.heating { visibility: hidden; }' });
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-clock-ending-evening.png');
});

test('Stop the clock: a guest gets three practice tries, and nothing is kept', async ({ page }) => {
	const before = await playedSnapshot(page);
	await page.goto('/games/clock');
	await page.getByRole('link', { name: /Guest/ }).click();
	await expect(page).toHaveURL(/\/games\/clock\/guest$/);
	await expect(page.getByRole('heading', { name: 'Guest’s practice clock' })).toBeVisible();
	const text = (await page.getByText(/^The time from \w+day \d+ \w+ · try 1 of 3 · not kept$/).textContent())!;
	const date = /from (\w+ \d+ \w+)/.exec(text)![1]!;
	const day = new Date(`${date} 2026 12:00 UTC`).toISOString().slice(0, 10);
	expect(day < TODAY).toBe(true);
	const target = targetTimeFor(day);
	await expect(page.getByText(`Stop at ${target} seconds`)).toBeVisible();

	let sent = 0;
	page.on('request', (request) => (sent += request.method() === 'POST' ? 1 : 0));
	await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2 * SECOND);
	for (const by of [-400, 60, 900]) await tryFor(page, target * SECOND + by);
	await expect(tries(page)).toHaveText([/0\.40 early\s*$/, /0\.06 late · best/, /0\.90 late\s*$/]);
	await expect(page.getByRole('status')).toHaveText('Your closest was 0.06 away');
	expect(await chimes(page)).toBe(0);
	await expect(page.getByRole('list', { name: 'Today' })).toHaveCount(0);
	expect(sent).toBe(0);
	await page.clock.runFor(SECOND);
	await closeWithDone(page);
	expect(await playedSnapshot(page)).toEqual(before);
});

test.describe('Stop the clock on a touch screen', () => {
	test.use({ hasTouch: true });

	// Real touches: unlike a mouse's, one that goes down on Stop clicks Done as it lifts, as Done has taken its place.
	async function fingerOn(page: Page) {
		const cdp = await page.context().newCDPSession(page);
		return {
			down: async (button: Locator) => {
				const box = (await button.boundingBox())!;
				const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
				await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
			},
			lift: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
		};
	}

	/** Opens a guest's third try, ready to stop, and counts the clicks Done gets. */
	async function openLastTry(page: Page) {
		await openClock(page, '/games/clock/guest');
		await page.evaluate(() => {
			const counts = window as unknown as { doneClicks: number };
			counts.doneClicks = 0;
			document.addEventListener('click', (event) => {
				if ((event.target as Element).closest('button.done')) counts.doneClicks++;
			});
		});
		for (let i = 0; i < 2; i++) await tryFor(page, 3 * SECOND);
		await page.clock.runFor(SECOND);
		await startButton(page).tap();
		await page.clock.runFor(3 * SECOND);
	}

	/** Done has had its click, and the ending is still there. Then a new touch on Done closes it. */
	async function staysUntilDone(page: Page) {
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { doneClicks: number }).doneClicks))
			.toBeGreaterThan(0);
		await page.clock.resume();
		// Time for the page to leave, if it were going to.
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/games\/clock\/guest$/);
		await expect(page.getByRole('status')).toHaveText(/^Your closest was/);
		await doneButton(page).tap();
		await expect(page).toHaveURL(/\/games\/clock$/);
	}

	test('a finger held on the last Stop, then lifted, leaves the ending open', async ({ page }) => {
		const finger = await fingerOn(page);
		await openLastTry(page);
		await finger.down(stopButton(page));
		await expect(doneButton(page)).toBeVisible();
		await page.clock.runFor(2 * SECOND);
		await finger.lift();
		await staysUntilDone(page);
	});

	test('a double tap on the last Stop, the second one held, leaves the ending open', async ({ page }) => {
		const finger = await fingerOn(page);
		await openLastTry(page);
		await stopButton(page).tap();
		await expect(doneButton(page)).toBeVisible();
		await page.clock.runFor(200);
		await finger.down(doneButton(page));
		await page.clock.runFor(2 * SECOND);
		await finger.lift();
		await staysUntilDone(page);
	});
});

// Family Wars (AB#198). The throw, hits, bites and turns are unit tested in src/lib/family-wars.test.ts. In the browser,
// the time stands still but for when a test moves it, and the random numbers are fixed (./family-wars.ts).
const warsStart = (page: Page) => page.getByRole('button', { name: 'Start', exact: true });

/** Opens Family Wars with the time standing still, always at the same moment, so the drawing is the same each run. */
async function openWars(page: Page, url = '/games/wars') {
	await page.goto(url);
	await expect(warsStart(page)).toBeVisible();
	await page.clock.pauseAt(new Date(new Date(NOW).getTime() + 30 * SECOND));
}

/** Lets go of a pull, and waits for the pie to land and, unless the game's over, the next turn. */
async function throwPie(page: Page, pull: { x: number; y: number }, lands: string) {
	await pullBack(page, pull);
	await page.mouse.up();
	// In steps, as what it says when the pie lands shows for only 1.3 seconds.
	for (let i = 0; i < 20 && (await says(page).innerText()) !== lands; i++) await page.clock.runFor(300);
	await expect(says(page)).toHaveText(lands);
	await page.clock.runFor(1400);
}

test('Family Wars opens on choosing two players, a third replacing the last, and Start needs two', async ({ page }) => {
	await page.goto('/games');
	await gameCard(page, 'Family Wars').click();
	await expect(page).toHaveURL(/\/games\/wars$/);
	await expect(page.getByRole('group', { name: 'Players' }).getByRole('button')).toHaveText([
		/Ross/,
		/Sam/,
		/Maya/,
		/Leo/,
		/Guest/
	]);
	await expect(warsStart(page)).toBeDisabled();
	await choice(page, 'Maya').click();
	await expect(choice(page, 'Maya')).toContainText('On the left');
	await expect(warsStart(page)).toBeDisabled();
	await choice(page, 'Leo').click();
	await expect(choice(page, 'Leo')).toContainText('On the right');
	await expect(warsStart(page)).toBeEnabled();

	await choice(page, 'Guest').click();
	await expect(choice(page, 'Maya')).toContainText('On the left');
	await expect(choice(page, 'Guest')).toContainText('On the right');
	await expect(choice(page, 'Leo')).toHaveAttribute('aria-pressed', 'false');

	// A second tap takes someone off again.
	await choice(page, 'Guest').click();
	await expect(warsStart(page)).toBeDisabled();
	await choice(page, 'Guest').click();
	await warsStart(page).click();
	for (const name of ['Maya', 'Guest'])
		await expect(player(page, name).getByRole('img', { name: '3 hearts' })).toBeVisible();
	await expect(says(page)).toHaveText(/^(Maya|Guest): pull back and let go$/);
});

test('Family Wars: a very short pull throws nothing, and a longer one throws and passes the turn', async ({ page }) => {
	await openWars(page);
	await startWars(page, 'Maya', 'Leo');
	await expect(player(page, 'Leo')).toHaveAttribute('aria-current', 'true');
	await expect(player(page, 'Maya')).toHaveAttribute('aria-current', 'false');

	await pullBack(page, { x: 20, y: 20 });
	await page.mouse.up();
	await page.clock.runFor(4000);
	await expect(says(page)).toHaveText('Leo: pull back and let go');

	await throwPie(page, { x: 60, y: 60 }, 'Missed!');
	await expect(says(page)).toHaveText('Maya: pull back and let go');
	await expect(player(page, 'Maya')).toHaveAttribute('aria-current', 'true');
	// Backwards, off the side.
	await throwPie(page, { x: 200, y: 30 }, 'Off the table!');
	await expect(says(page)).toHaveText('Leo: pull back and let go');
});

const FOOD_NAMES = ['Custard pie', 'Sprout', 'Jelly', 'Watermelon', 'Pizza frisbee'];

/** Only this food is chosen, of the five. */
async function expectChosen(page: Page, name: string) {
	const foods = wars(page).getByRole('group', { name: 'What to throw' }).getByRole('button');
	await expect(foods).toHaveText(FOOD_NAMES);
	for (const each of FOOD_NAMES) await expect(food(page, each)).toHaveAttribute('aria-pressed', String(each === name));
}

test('Family Wars: tapping a food puts it in the player’s hand, without throwing or ending the turn', async ({
	page
}) => {
	await openWars(page);
	await startWars(page, 'Maya', 'Leo');
	await expectChosen(page, 'Custard pie');
	await expect(wars(page)).toContainText('Flies in a curve. Landing close is enough.');
	/** What Leo, on the right, has in his hand. */
	const inHand = () =>
		game(page).evaluate((canvas: HTMLCanvasElement) =>
			canvas.getContext('2d')!.getImageData(1480, 400, 160, 90).data.join()
		);
	const seen = new Set([await inHand()]);
	for (const name of FOOD_NAMES.slice(1)) {
		await food(page, name).click();
		await expectChosen(page, name);
		await page.clock.runFor(100);
		seen.add(await inHand());
		await expect(says(page)).toHaveText('Leo: pull back and let go');
	}
	expect(seen.size).toBe(5);
	await expect(wars(page)).toContainText('Glides nearly straight, but the wind takes it.');
});

test('Family Wars: the foods can’t be changed during a pull, and hide until the next turn', async ({ page }) => {
	await openWars(page);
	await startWars(page, 'Maya', 'Leo');
	await food(page, 'Jelly').click();
	await pullBack(page, { x: 60, y: 60 });
	// As a second finger would.
	await food(page, 'Sprout').dispatchEvent('click');
	await expectChosen(page, 'Jelly');
	await page.mouse.up();
	await page.clock.runFor(100);
	const foods = wars(page).getByRole('group', { name: 'What to throw' });
	await expect(foods).toBeHidden();
	for (let i = 0; i < 40 && (await says(page).innerText()) !== 'Missed!'; i++) await page.clock.runFor(100);
	await expect(says(page)).toHaveText('Missed!');
	await expect(foods).toBeHidden();
	await page.clock.runFor(1400);
	await expect(foods).toBeVisible();
});

test('Family Wars: each player starts on the food they threw last, and a new game on the custard pie', async ({
	page
}) => {
	test.slow();
	await openWars(page);
	await startWars(page, 'Maya', 'Leo');
	await food(page, 'Watermelon').click();
	await throwPie(page, pullThatHits(1, 'melon'), 'Splat! Maya is hit');
	await expectChosen(page, 'Custard pie');
	await food(page, 'Sprout').click();
	await throwPie(page, { x: -60, y: 60 }, 'Missed!');
	await expectChosen(page, 'Watermelon');
	await throwPie(page, pullThatHits(1, 'melon'), 'Splat! Maya is hit');
	await expectChosen(page, 'Sprout');
	await throwPie(page, { x: -60, y: 60 }, 'Missed!');
	await throwPie(page, pullThatHits(1, 'melon'), 'Splat! Maya is hit');

	await page.getByRole('button', { name: 'Play again' }).click();
	await expectChosen(page, 'Custard pie');
	await throwPie(page, { x: 60, y: 60 }, 'Missed!');
	await expectChosen(page, 'Custard pie');

	await food(page, 'Jelly').click();
	await page.getByRole('button', { name: 'End game' }).click();
	await startWars(page, 'Maya', 'Leo');
	await expectChosen(page, 'Custard pie');
});

test('Family Wars: a whole game, its ending, Play again and Done, and nothing saved', async ({ page }) => {
	// Two whole games, drawn frame by frame.
	test.slow();
	const before = await playedSnapshot(page);
	const sent: string[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'GET') sent.push(request.url());
	});

	await openWars(page);
	await startWars(page, 'Maya', 'Leo');
	for (const hearts of ['2 hearts', '1 heart', '0 hearts']) {
		await throwPie(page, pullThatHits(1), 'Splat! Maya is hit');
		await expect(player(page, 'Maya').getByRole('img', { name: hearts })).toBeVisible();
		if (hearts !== '0 hearts') await throwPie(page, { x: -60, y: 60 }, 'Missed!');
	}
	const ending = page.getByRole('alertdialog');
	await expect(ending.getByRole('heading')).toHaveText('Leo wins!');
	await expect(ending).toContainText('3 hearts left, after 5 throws between you.');

	await ending.getByRole('button', { name: 'Play again' }).click();
	await expect(ending).toBeHidden();
	for (const name of ['Maya', 'Leo'])
		await expect(player(page, name).getByRole('img', { name: '3 hearts' })).toBeVisible();
	// This time the one on the left wins.
	await throwPie(page, { x: 60, y: 60 }, 'Missed!');
	for (let hit = 1; hit <= 3; hit++) {
		await throwPie(page, pullThatHits(0), 'Splat! Leo is hit');
		if (hit < 3) await throwPie(page, { x: 60, y: 60 }, 'Missed!');
	}
	await expect(ending.getByRole('heading')).toHaveText('Maya wins!');
	await ending.getByRole('button', { name: 'Done' }).click();
	await expect(warsStart(page)).toBeDisabled();
	await expect(choice(page, 'Maya')).toHaveAttribute('aria-pressed', 'false');

	expect(sent).toEqual([]);
	await page.clock.resume();
	expect(await playedSnapshot(page)).toEqual(before);
});

test('Family Wars: End game, the menu and two minutes untouched each end the game', async ({ page }) => {
	const fresh = async () => {
		await expect(warsStart(page)).toBeDisabled();
		for (const pressed of await page.getByRole('group', { name: 'Players' }).getByRole('button').all())
			await expect(pressed).toHaveAttribute('aria-pressed', 'false');
	};
	await page.goto('/games/wars');
	await startWars(page, 'Ross', 'Guest');
	await page.getByRole('button', { name: 'End game' }).click();
	await fresh();

	await startWars(page, 'Ross', 'Guest');
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await gameCard(page, 'Family Wars').click();
	await fresh();

	await startWars(page, 'Ross', 'Guest');
	// The Hub checks for changes each minute, which mustn't end the game.
	await page.clock.fastForward('01:50');
	await expect(says(page)).toHaveText('Guest: pull back and let go');
	await page.clock.fastForward('00:15');
	await expect(page).toHaveURL(/\/$/);
	await page.goto('/games/wars');
	await fresh();
});

test('Family Wars: with reduced motion the characters keep still', async ({ page }) => {
	await openWars(page);
	// There's no wind, so the clouds are still too: only the characters could move.
	await startWars(page, 'Maya', 'Leo');
	const moves = async () => {
		await page.clock.runFor(100);
		const before = await picture(page);
		await page.clock.runFor(500);
		return (await picture(page)) !== before;
	};
	expect(await moves()).toBe(true);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	expect(await moves()).toBe(false);
});

// So the Pi doesn't heat up (AB#201). While paused is in timers.spec.ts.
test('Family Wars: nothing is redrawn while choosing players or 10 seconds after the end, but for the theme', async ({
	page
}) => {
	test.slow();
	await countDrawings(page);
	await openWars(page, '/games/wars?theme=day');
	await page.clock.runFor(100);
	await expectStill(page);

	await startWars(page, 'Maya', 'Leo');
	for (const last of [false, false, true]) {
		await throwPie(page, pullThatHits(1), 'Splat! Maya is hit');
		if (!last) await throwPie(page, { x: -60, y: 60 }, 'Missed!');
	}
	await expect(page.getByRole('alertdialog')).toBeVisible();
	// The winner is still jumping.
	expect((await drawnIn(page, 1000)).drawn).toBeGreaterThan(50);
	await page.clock.runFor(9000);
	await expectStill(page);

	await page.getByRole('button', { name: 'Play again' }).click();
	expect((await drawnIn(page, 1000)).drawn).toBeGreaterThan(20);
});

test('Family Wars: drawn at most 30 times a second while a player thinks, and on every refresh while things move', async ({
	page
}) => {
	await countDrawings(page);
	await openWars(page);
	// With a wind, so the clouds drift.
	await startWars(page, 'Maya', 'Leo', 7);
	await page.clock.runFor(100);
	/** The sky above the hills, where only the clouds move, and the player on the left. */
	const parts = () =>
		game(page).evaluate((canvas: HTMLCanvasElement) => {
			const pixels = (...box: [number, number, number, number]) =>
				canvas
					.getContext('2d')!
					.getImageData(...box)
					.data.join();
			return [pixels(0, 100, canvas.width, 180), pixels(150, 400, 200, 240)];
		});
	const [sky, left] = await parts();
	const thinking = await drawnIn(page, 2000);
	expect(thinking.refreshes).toBeGreaterThan(110);
	expect(thinking.drawn).toBeLessThanOrEqual(61);
	expect(thinking.drawn).toBeGreaterThan(50);
	const [skyLater, leftLater] = await parts();
	expect(skyLater === sky, 'the clouds keep still').toBe(false);
	expect(leftLater === left, 'the player keeps still').toBe(false);

	const everyRefresh = async (ms: number) => {
		const { drawn, refreshes } = await drawnIn(page, ms);
		expect(refreshes).toBeGreaterThan(10);
		expect(Math.abs(drawn - refreshes)).toBeLessThanOrEqual(1);
	};
	await pullBack(page, { x: 60, y: 60 });
	await everyRefresh(500);
	await page.mouse.up();
	await everyRefresh(300);
	for (let i = 0; i < 40 && (await says(page).innerText()) !== 'Missed!'; i++) await page.clock.runFor(100);
	await expect(says(page)).toHaveText('Missed!');
	// The custard.
	await everyRefresh(300);
});

for (const [theme, suffix] of [
	['day', ''],
	['evening', '-evening']
] as const) {
	test(`Family Wars matches the prototype: choosing, aiming, the foods, hits and the ending, in the ${theme} theme`, async ({
		page
	}) => {
		test.slow();
		await openWars(page, `/games/wars?theme=${theme}`);
		await page.evaluate(() => document.fonts.ready);
		await choice(page, 'Maya').click();
		await page.clock.runFor(100);
		await expect(page).toHaveScreenshot(`games-wars-choosing${suffix}.png`);
		await choice(page, 'Maya').click();

		// A landscape with a wind to the left, and Leo to throw first.
		await startWars(page, 'Maya', 'Leo', 7);
		await pullBack(page, { x: 150, y: 140 });
		await page.clock.runFor(500);
		await expect(wars(page).getByRole('img', { name: /^Wind \d to the/ })).toBeVisible();
		await expect(page).toHaveScreenshot(`games-wars-aiming${suffix}.png`);
		await page.mouse.up();
		await page.getByRole('button', { name: 'End game' }).click();

		await startWars(page, 'Maya', 'Leo', 7);
		await food(page, 'Jelly').click();
		await page.clock.runFor(500);
		await expect(page).toHaveScreenshot(`games-wars-foods${suffix}.png`);
		await page.getByRole('button', { name: 'End game' }).click();

		// A splat in the food's own colours, on the other player and flying off.
		await startWars(page, 'Maya', 'Leo');
		await food(page, 'Watermelon').click();
		await pullBack(page, pullThatHits(1, 'melon'));
		await fixRandom(page, 3);
		await page.mouse.up();
		for (let i = 0; i < 40 && !(await says(page).innerText()).startsWith('Splat!'); i++) await page.clock.runFor(100);
		await expect(says(page)).toHaveText('Splat! Maya is hit');
		await page.clock.runFor(200);
		await expect(page).toHaveScreenshot(`games-wars-splat${suffix}.png`);
		await page.getByRole('button', { name: 'End game' }).click();

		await startWars(page, 'Maya', 'Leo');
		await throwPie(page, pullThatHits(1), 'Splat! Maya is hit');
		await throwPie(page, { x: -60, y: 60 }, 'Missed!');
		await throwPie(page, pullThatHits(1), 'Splat! Maya is hit');
		await throwPie(page, { x: -60, y: 60 }, 'Missed!');
		await pullBack(page, pullThatHits(1));
		// So the custard flies every way.
		await fixRandom(page, 3);
		await page.mouse.up();
		for (let i = 0; i < 40 && !(await says(page).innerText()).startsWith('Splat!'); i++) await page.clock.runFor(100);
		await expect(says(page)).toHaveText('Splat! Maya is hit');
		await page.clock.runFor(200);
		await expect(page).toHaveScreenshot(`games-wars-hit${suffix}.png`);
		await page.clock.runFor(3000);
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await expect(page).toHaveScreenshot(`games-wars-ending${suffix}.png`);
	});
}

// Snake (AB#203). Its rules are unit tested in src/lib/snake.test.ts. In the browser, the time stands still but for when
// a test moves it, and the fruit goes where a test says (./snake.ts). The sample starts with Leo on 14, Maya on 9, Ross
// on 6 and Sam not played. The tests that change a score use Sam's, and come after the screenshots.
const snakeEnding = (page: Page) => page.getByRole('alertdialog');

for (const [theme, suffix] of [
	['day', ''],
	['evening', '-evening']
] as const) {
	test(`Snake matches the prototype: choosing, playing, an edge and the ending, in the ${theme} theme`, async ({
		page
	}) => {
		await snake.open(page, `/games/snake?theme=${theme}`);
		await page.evaluate(() => document.fonts.ready);
		await snake.choice(page, 'Maya').click();
		await page.clock.runFor(100);
		await expect(page).toHaveScreenshot(`games-snake-choosing${suffix}.png`);

		// Five fruit in its way, then one that isn't.
		const fruit: snake.Square[] = [
			[8, 5],
			[10, 5],
			[12, 5],
			[14, 5],
			[16, 5],
			[22, 3]
		];
		await snake.start(page, 'Maya', fruit);
		await expect(snake.region(page).getByRole('status')).toHaveText('3');
		await page.clock.runFor(snake.msUntil(fruit, (game) => game.score === 5 && game.body[0]![0] === 18));
		await expect(snake.score(page, 5)).toBeVisible();
		await snake.swipe(page, 'down');
		await page.clock.runFor(500);
		await snake.swipe(page, 'right');
		await page.clock.runFor(400);
		await expect(page).toHaveScreenshot(`games-snake-playing${suffix}.png`);

		// The board's squares are square, and nothing's squashed.
		const box = (await page.locator('canvas').boundingBox())!;
		expect(box.width / box.height).toBeCloseTo(1856 / 764, 2);
		const { width, height } = await page
			.locator('canvas')
			.evaluate((c: HTMLCanvasElement) => ({ width: c.width, height: c.height }));
		expect([box.width, box.height]).toEqual([width, height]);
		await page.getByRole('button', { name: 'End game' }).click();

		// Partway through the edge on the right.
		await snake.start(page, 'Maya', fruit);
		await page.clock.runFor(snake.msUntil(fruit, (game) => game.body[0]![0] === 0 && game.along > 0.4));
		await expect(page).toHaveScreenshot(`games-snake-edge${suffix}.png`);

		await snake.crash(page);
		await page.clock.runFor(1000);
		await expect(snakeEnding(page)).toContainText('Maya scored 5');
		await expect(snakeEnding(page)).toContainText('Your best today is 9.');
		await expect(page).toHaveScreenshot(`games-snake-ending${suffix}.png`);
	});
}

test('Snake opens on choosing a player, with each Member’s best today, and Start needs one', async ({ page }) => {
	await page.goto('/games');
	await gameCard(page, 'Snake').click();
	await expect(page).toHaveURL(/\/games\/snake$/);
	await expect(page.getByRole('group', { name: 'Player' }).getByRole('button')).toHaveText([
		/Ross\s*Best today 6/,
		/Sam\s*Not played yet/,
		/Maya\s*Best today 9/,
		/Leo\s*Best today 14/,
		/Guest\s*Just for fun/
	]);
	const start = page.getByRole('button', { name: 'Start', exact: true });
	await expect(start).toBeDisabled();
	await snake.choice(page, 'Leo').click();
	await expect(start).toBeEnabled();
});

test('Snake: a Guest’s game keeps nothing', async ({ page }) => {
	const before = await playedSnapshot(page);
	const sent: string[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'GET') sent.push(request.url());
	});
	await snake.open(page);
	await snake.start(page, 'Guest', [
		[8, 5],
		[0, 0]
	]);
	await page.clock.runFor(4000);
	await expect(snake.score(page, 1)).toBeVisible();
	await snake.crash(page);
	await page.clock.runFor(1000);
	await expect(snakeEnding(page)).toContainText('Guest scored 1');
	await expect(snakeEnding(page).getByRole('listitem')).toHaveText([/Leo\s*14/, /Maya\s*9/, /Ross\s*6/]);
	await snakeEnding(page).getByRole('button', { name: 'Play again' }).click();
	await page.clock.runFor(4000);
	await expect(snake.score(page, 1)).toBeVisible();
	await page.clock.resume();
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	expect(sent).toEqual([]);
	expect(await playedSnapshot(page)).toEqual(before);
});

test('Snake: nothing is redrawn while choosing a player, paused, or once a game has ended, but for the theme', async ({
	page
}) => {
	test.slow();
	await countDrawings(page);
	await snake.open(page, '/games/snake?theme=day');
	await page.clock.runFor(100);
	await expectStill(page, snake.canvas(page));

	await snake.start(page, 'Guest', [
		[8, 5],
		[0, 0]
	]);
	await page.clock.runFor(2500);
	expect((await drawnIn(page, 1000)).drawn).toBeGreaterThan(50);
	await page.getByRole('button', { name: 'Pause' }).click();
	await page.clock.runFor(100);
	await expectStill(page, snake.canvas(page));

	await page.getByRole('button', { name: 'Carry on' }).click();
	await page.clock.runFor(4000);
	await snake.crash(page);
	await page.clock.runFor(1000);
	await expect(snakeEnding(page)).toBeVisible();
	await expectStill(page, snake.canvas(page));
});

test('Snake: the board is copied at the size it’s shown, not shrunk for every frame', async ({ page }) => {
	await page.addInitScript(() => {
		const copies: number[][] = [];
		Object.assign(window, { copies });
		const { drawImage } = CanvasRenderingContext2D.prototype;
		CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
			const { width, height } = args[0] as HTMLCanvasElement;
			const { a, d } = this.getTransform();
			copies.push([width, height, args.length > 3 ? NaN : a, d]);
			return drawImage.apply(this, args as Parameters<typeof drawImage>);
		} as typeof drawImage;
	});
	await snake.open(page);
	await snake.start(page, 'Guest', [[0, 0]]);
	await page.clock.runFor(3000);
	const { width, height } = (await snake.canvas(page).boundingBox())!;
	const copies = await page.evaluate(() => (window as unknown as { copies: number[][] }).copies);
	expect(copies.length).toBeGreaterThan(50);
	expect(new Set(copies.map(String))).toEqual(new Set([String([width, height, 1, 1])]));
});

test('Snake: Pause holds it still, and Carry on counts down 3, 2, 1 from the same place', async ({ page }) => {
	await snake.open(page);
	await snake.start(page, 'Guest', [[0, 0]]);
	await page.clock.runFor(3000);
	await page.getByRole('button', { name: 'Pause' }).click();
	await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
	await page.clock.runFor(100);
	const held = await snake.bodyPixels(page);
	await page.clock.runFor(5000);
	expect((await snake.bodyPixels(page)) === held).toBe(true);
	await page.getByRole('button', { name: 'Carry on' }).click();
	await snake.countsDown(page, held);
});

test.describe('Snake on a touch screen', () => {
	test.use({ hasTouch: true });

	test('a swipe turns it before the finger lifts, one slide makes several turns, and never straight back', async ({
		page
	}) => {
		await snake.open(page);
		await snake.start(page, 'Guest', [
			[8, 5],
			[0, 0]
		]);
		await page.clock.runFor(4000);
		await expect(snake.score(page, 1)).toBeVisible();

		const cdp = await page.context().newCDPSession(page);
		let [x, y] = [1200, 500];
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
		const slide = async (across: number, down: number, ms = 230) => {
			// In small steps, as a finger moves. The first few pixels may be held back, in case it's a tap.
			for (let i = 0; i < 6; i++) {
				[x, y] = [x + across / 6, y + down / 6];
				await touch('touchMove');
			}
			await page.clock.runFor(ms);
		};
		await touch('touchStart');
		// Straight back, which would run it into itself.
		await slide(-60, 0);
		await page.clock.runFor(1000);
		// Round in a ring, five squares long, without lifting.
		await slide(0, 60, 0);
		await slide(-60, 0);
		await expect(snakeEnding(page)).toBeHidden();
		await slide(0, -60);
		await page.clock.runFor(1500);
		// The finger's still down.
		await expect(snakeEnding(page)).toContainText('Guest scored 1');
		await touch('touchEnd');
	});

	test('a finger still sliding after two minutes keeps the game', async ({ page }) => {
		await page.goto('/games/snake');
		await snake.start(page, 'Guest', [[0, 0]]);
		const cdp = await page.context().newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 500 }] });
		await touch('touchStart', 800);
		for (let i = 1; i <= 5; i++) {
			await page.clock.fastForward('00:40');
			await touch('touchMove', 800 + i * 30);
		}
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/games\/snake$/);
		await touch('touchEnd');
	});
});

test('Snake: a score is kept after running into itself, End game, and leaving partway, and a lower one never replaces it', async ({
	page
}) => {
	test.slow();
	const best = async (score: number) => {
		await page.goto('/games/snake');
		await expect(snake.choice(page, 'Sam')).toContainText(`Best today ${score}`);
	};
	/** Eats so many fruit, in a line. */
	const eat = async (count: number) => {
		const fruit: snake.Square[] = [...Array.from({ length: count }, (_, i): snake.Square => [8 + 2 * i, 5]), [0, 0]];
		await snake.start(page, 'Sam', fruit);
		await page.clock.runFor(snake.msUntil(fruit, (game) => game.score === count) + 100);
		await expect(snake.score(page, count)).toBeVisible();
	};

	await snake.open(page);
	await eat(1);
	await snake.crash(page);
	await page.clock.runFor(1000);
	const ending = snakeEnding(page);
	await expect(ending.getByRole('heading')).toHaveText('Sam scored 1');
	await expect(ending).toContainText('Your best today.');
	await expect(ending.getByRole('listitem')).toHaveText([/Leo\s*14/, /Maya\s*9/, /Ross\s*6/, /Sam\s*1/]);
	await ending.getByRole('button', { name: 'Play again' }).click();
	await expect(ending).toBeHidden();
	await expect(snake.score(page, 0)).toBeVisible();
	await page.getByRole('button', { name: 'End game' }).click();
	await expect(snake.choice(page, 'Sam')).toContainText('Best today 1');
	await best(1);

	await snake.open(page);
	await eat(2);
	await page.getByRole('button', { name: 'End game' }).click();
	await expect(snake.choice(page, 'Sam')).toContainText('Best today 2');
	await best(2);

	// By the menu, and by the page closing.
	await snake.open(page);
	await eat(3);
	await page.clock.resume();
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await best(3);
	await snake.open(page);
	await eat(4);
	await best(4);

	// A lower score, which ends by Done.
	await snake.open(page);
	await eat(1);
	await snake.crash(page);
	await page.clock.runFor(1000);
	await expect(ending).toContainText('Your best today is 4.');
	await ending.getByRole('button', { name: 'Done' }).click();
	await expect(snake.choice(page, 'Sam')).toHaveAttribute('aria-pressed', 'false');
	await best(4);
});

test('Snake: two minutes untouched goes back to Today with the snake still moving, and the score is kept', async ({
	page
}) => {
	await page.goto('/games/snake');
	const fruit: snake.Square[] = [
		[8, 5],
		[10, 5],
		[12, 5],
		[14, 5],
		[16, 5],
		[0, 0]
	];
	await snake.start(page, 'Sam', fruit);
	await page.clock.runFor(snake.msUntil(fruit, (game) => game.score === 5) + 500);
	await expect(snake.score(page, 5)).toBeVisible();
	// The Hub checks for changes each minute, which mustn't end the game.
	await page.clock.fastForward('01:40');
	await expect(snake.score(page, 5)).toBeVisible();
	const before = await snake.bodyPixels(page);
	await page.clock.runFor(1000);
	expect((await snake.bodyPixels(page)) === before, 'still moving').toBe(false);
	await page.clock.fastForward('00:20');
	await expect(page).toHaveURL(/\/$/);
	await page.goto('/games/snake');
	await expect(snake.choice(page, 'Sam')).toContainText('Best today 5');
	// And it's played today.
	await page.goto('/games');
	await expect(gameCard(page, 'Snake')).toContainText('4 of 4 played today');
});
