import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { HEATING_URL, NOW } from '../playwright.config.ts';
import { drawFor, solutionFor } from '../src/lib/server/games/numbers.ts';
import { wordFor } from '../src/lib/server/games/today.ts';
import { dayKey } from '../src/lib/time.ts';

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
// Number, Leo and Sam with two Words each, and Ross with today's Word. Last week Maya solved three Words.
const gameCard = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) });
const leaderboard = (page: Page) => page.getByRole('list', { name: 'Leaderboard' }).getByRole('listitem');

test('the Games tab opens the front page: the games, who’s played today, and this week’s leaderboard', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Games', exact: true }).click();
	await expect(page).toHaveURL(/\/games$/);
	await expect(page.getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('aria-current', 'page');

	// Ross, Maya and Leo have started or finished each game today; Sam hasn't played either.
	for (const game of ['Word of the day', 'Number of the day']) {
		const card = gameCard(page, game);
		await expect(card).toContainText('3 of 4 played today');
		for (const name of ['Ross', 'Maya', 'Leo']) await expect(card.getByTitle(name, { exact: true })).toBeVisible();
		await expect(card.getByTitle('Sam: not yet')).toBeVisible();
	}

	await expect(page.getByText('Mon 26 Oct – Sun 1 Nov')).toBeVisible();
	await expect(leaderboard(page)).toHaveText([
		/^\s*1st\s*M\s*Maya\s*Word 3 · Number 1 · 6 days in a row\s*4 wins\s*$/,
		/^\s*Joint 2nd\s*L\s*Leo\s*Word 2 · Number 0 · 5 days in a row\s*2 wins\s*$/,
		/^\s*Joint 2nd\s*S\s*Sam\s*Word 2 · Number 0 · 3 days in a row\s*2 wins\s*$/,
		/^\s*4th\s*R\s*Ross\s*Word 1 · Number 0\s*1 win\s*$/
	]);
	await expect(page.getByText('Last week: Maya won, with 3 wins')).toBeVisible();

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-front.png');
	await page.goto('/games?theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('games-front-evening.png');
});

test('a game card opens its Who’s playing, and All games goes back', async ({ page }) => {
	for (const [game, path] of [
		['Word of the day', /\/games\/word$/],
		['Number of the day', /\/games\/numbers$/]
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

/** What the three pages say about who has played, as text, without the header's clock. */
async function playedSnapshot(page: Page) {
	const seen: string[] = [];
	for (const path of ['/games', '/games/word', '/games/numbers']) {
		await page.goto(path);
		seen.push(await page.locator('main').innerText());
	}
	return seen;
}

test('each game’s Who’s playing has a Guest card after the Members’', async ({ page }) => {
	for (const [path, line] of [
		['/games/word', 'A practice word from an earlier day. Not kept.'],
		['/games/numbers', 'Practice numbers from an earlier day. Not kept.']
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
