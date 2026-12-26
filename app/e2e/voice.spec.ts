import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { NOW, VOICE_URL } from '../playwright.config.ts';
import { choice, startWars } from './family-wars.ts';

// The wall shows the Shopping list while someone adds by voice (AB#164). The backend's Alexa messages reach the screen
// on /api/changes; these tests play them in through a fake EventSource, with no backend. They run on a Hub of their own,
// in order, as they change its Shopping list and timers. Each runs at a set time, Wednesday 08:15 unless it tests the
// night, since in Sleep hours the sleep screen covers the Hub (AB#172). The decisions are unit tested in
// src/lib/voice.test.ts.

test.use({ baseURL: VOICE_URL });
test.describe.configure({ mode: 'serial' });

const origin = { origin: VOICE_URL };
const NIGHT = new Date('2026-10-28T23:00:00Z');

declare global {
	interface Window {
		__changes?: { onmessage: (event: { data: string }) => void };
	}
}

test.beforeEach(async ({ page, request }) => {
	await page.addInitScript(() => {
		class FakeEventSource {
			onmessage: (event: { data: string }) => void = () => {};
			constructor() {
				window.__changes = this;
			}
			close() {}
		}
		window.EventSource = FakeEventSource as unknown as typeof EventSource;
	});
	const { timers } = (await (await request.get('/api/timers')).json()) as { timers: { id: number }[] };
	for (const { id } of timers) await request.delete(`/api/timers/${id}`, { headers: origin });
});

/** Plays a message from the backend, once the screen is listening. */
async function hear(page: Page, message: object) {
	await expect.poll(() => page.evaluate(() => !!window.__changes)).toBe(true);
	await page.evaluate((m) => window.__changes!.onmessage({ data: JSON.stringify(m) }), message);
}
const started = (page: Page) => hear(page, { alexa: 'started' });
const ended = (page: Page) => hear(page, { alexa: 'ended' });
const shoppingChanged = (page: Page) => hear(page, { list: 'shopping' });

const add = async (request: APIRequestContext, text: string) =>
	expect((await request.post('/api/shopping', { data: { action: 'add', text }, headers: origin })).status()).toBe(200);
const unique = () => Math.random().toString(36).slice(2, 7);
const row = (page: Page, text: string) => page.locator('section.shopping li').filter({ hasText: text });

test('started shows the Shopping list from Today, Week, Settings and the Photos slideshow', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	for (const path of ['/', '/week', '/settings', '/photos/slideshow']) {
		await page.goto(path);
		await started(page);
		await expect(page).toHaveURL(/\/shopping$/);
		await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
	}
});

test('started closes an open panel', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/');
	await page.locator('header .timer').click();
	const panel = page.getByRole('dialog', { name: 'Timers' });
	await expect(panel).toBeVisible();
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await expect(panel).toBeHidden();

	// Already on Shopping, a panel closes too.
	await page.locator('header .timer').click();
	await expect(panel).toBeVisible();
	await started(page);
	await expect(panel).toBeHidden();
});

test('an item added during the conversation appears and flashes, with no touch', async ({ page, request }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/week');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	const name = `Voice carrots ${unique()}`;
	await add(request, name);
	await shoppingChanged(page);
	await expect(row(page, name)).toBeVisible();
	await expect(row(page, name)).toHaveClass(/flash/);
});

test('ended returns to the view it was on, with its query, 10 s later', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/week?theme=evening');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await ended(page);
	await page.clock.fastForward('00:09');
	await expect(page).toHaveURL(/\/shopping$/);
	await page.clock.fastForward('00:02');
	await expect(page).toHaveURL(/\/week\?theme=evening$/);
});

test('ended leaves the screen where it is if the wall was touched during the conversation', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/week');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await page.mouse.click(960, 60);
	await ended(page);
	await page.clock.fastForward('00:15');
	await expect(page).toHaveURL(/\/shopping$/);
});

test('with no ended, it returns to Today two minutes after the last Shopping change heard', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/week');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await page.clock.fastForward('01:00');
	await shoppingChanged(page);
	await page.clock.fastForward('01:50');
	await expect(page).toHaveURL(/\/shopping$/);
	await page.clock.fastForward('00:15');
	await expect(page).toHaveURL(/\/$/);
});

test('a ringing timer stays on top, and Stop shows the Shopping list beneath', async ({ page, request }) => {
	await page.clock.install({ time: new Date(NOW) });
	await request.post('/api/timers', { data: { minutes: 1, name: 'Tea' }, headers: origin });
	await page.clock.setFixedTime(new Date(NOW));
	await page.goto('/');
	await page.clock.setFixedTime(new Date(new Date(NOW).getTime() + 70_000));
	const ringing = page.getByRole('alertdialog');
	await expect(ringing).toContainText('Tea');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await expect(ringing).toBeVisible();
	await ringing.getByRole('button', { name: 'Stop' }).click();
	await expect(ringing).toBeHidden();
	await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
});

test('in Sleep hours it wakes to the Shopping list, and sleeps again two minutes later', async ({ page }) => {
	await page.clock.install({ time: NIGHT });
	await page.goto('/week');
	const sleep = page.getByRole('button', { name: 'Wake the Hub' });
	await expect(sleep).toBeVisible();
	await started(page);
	await expect(sleep).toBeHidden();
	await expect(page).toHaveURL(/\/shopping$/);
	await page.clock.fastForward('01:50');
	await expect(sleep).toBeHidden();
	await page.clock.fastForward('00:15');
	await expect(sleep).toBeVisible();
});

test('with the on-screen keyboard open, started leaves the view and the typing alone', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/todos');
	await page.getByRole('button', { name: 'Add to-do' }).click();
	const keyboard = page.getByRole('group', { name: 'On-screen keyboard' });
	await expect(keyboard).toBeVisible();
	const box = page.locator('input:focus');
	await box.fill('Book the vet');
	await started(page);
	await expect(page).toHaveURL(/\/todos$/);
	await expect(keyboard).toBeVisible();
	await expect(box).toHaveValue('Book the vet');
});

test('on a list longer than 21 items, an item added by voice is scrolled into view', async ({ page, request }) => {
	await page.clock.install({ time: new Date(NOW) });
	const tag = unique();
	for (let i = 0; i < 24; i++) await add(request, `Bulk ${tag} ${String(i).padStart(2, '0')}`);
	await page.goto('/week');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	// A–Z puts it last, in a fourth column beyond the screen.
	const name = `Zzz voice ${tag}`;
	await add(request, name);
	await shoppingChanged(page);
	await expect(row(page, name)).toBeInViewport();
});

test('started ends a game of Family Wars, and coming back starts from choosing players', async ({ page }) => {
	await page.clock.install({ time: new Date(NOW) });
	await page.goto('/games/wars');
	await startWars(page, 'Maya', 'Leo');
	await started(page);
	await expect(page).toHaveURL(/\/shopping$/);
	await ended(page);
	await page.clock.fastForward('00:11');
	await expect(page).toHaveURL(/\/games\/wars$/);
	await expect(choice(page, 'Maya')).toHaveAttribute('aria-pressed', 'false');
});
