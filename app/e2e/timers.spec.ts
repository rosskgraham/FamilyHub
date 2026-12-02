import { expect, test, type Page } from '@playwright/test';
import { NOW, TIMERS_URL } from '../playwright.config.ts';

// The kitchen timers (AB#151): the Timer button and the soonest timer in the header, and the Timers panel. They run
// on a Hub of their own, in order, each test clearing what the one before started. The formatting and steps are tested
// in src/lib/timers.test.ts, and the store, including a restart, in src/lib/server/timers.

test.use({ baseURL: TIMERS_URL });
test.describe.configure({ mode: 'serial' });

const at = (minutes: number) => new Date(new Date(NOW).getTime() + minutes * 60_000);

test.beforeEach(async ({ page, request }) => {
	const { timers } = (await (await request.get('/api/timers')).json()) as { timers: { id: number }[] };
	for (const { id } of timers)
		expect((await request.delete(`/api/timers/${id}`, { headers: { origin: TIMERS_URL } })).status()).toBe(200);
	await page.clock.setFixedTime(new Date(NOW));
});

const openPanel = async (page: Page) => {
	await page.locator('header .timer').click();
	const panel = page.getByRole('dialog', { name: 'Timers' });
	await expect(panel).toBeVisible();
	return panel;
};

test('the Timer button is in the header between the date and the heating, on every view', async ({ page }) => {
	for (const path of ['/', '/week', '/shopping', '/settings']) {
		await page.goto(path);
		const button = page.getByRole('button', { name: 'Timer', exact: true });
		await expect(button).toBeVisible();
		const [date, timer, heating] = await Promise.all([
			page.locator('header .when').boundingBox(),
			button.boundingBox(),
			page.locator('header .heating').boundingBox()
		]);
		expect(timer!.x).toBeGreaterThanOrEqual(date!.x + date!.width);
		expect(timer!.x + timer!.width).toBeLessThanOrEqual(heating!.x);
	}
});

test('the 10 min preset starts a timer at once, in the panel and the header', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	const row = panel.getByTestId('running-timer');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('10:00');
	await expect(row).toContainText('10 min timer');
	await expect(row).toContainText('done at 08:25');
	await expect(page.locator('header .timer')).toContainText('10:00');
	await expect(page.locator('header .timer')).toContainText('10 min timer');
});

test('− and + set the length in steps, Start starts it with a chosen name', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: 'More minutes' }).click();
	await expect(panel.locator('.length')).toContainText('15');
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await panel.getByRole('button', { name: 'Fewer minutes' }).click();
	await expect(panel.locator('.length')).toContainText('9');
	await panel.getByRole('button', { name: 'Pasta' }).click();
	await panel.getByRole('button', { name: 'Start' }).click();
	await expect(panel.getByTestId('running-timer')).toContainText('Pasta');
	await expect(panel.getByTestId('running-timer')).toContainText('9:00');
	await expect(page.locator('header .timer')).toContainText('Pasta');
});

test('a typed name, with the Hub’s keyboard, shows on the timer', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: 'Type…' }).click();
	const box = page.getByRole('textbox', { name: 'Timer name' });
	await box.fill('Rice');
	await page.getByRole('dialog', { name: 'Name the timer' }).getByRole('button', { name: 'Done' }).click();
	await panel.getByRole('button', { name: '5 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toContainText('Rice');
	await expect(page.locator('header .timer')).toContainText('Rice');
});

test('with 4 running, the presets and Start are disabled and the panel says the limit', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	for (let i = 0; i < 4; i++) await panel.getByRole('button', { name: '1 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(4);
	await expect(panel.getByRole('button', { name: '10 min', exact: true })).toBeDisabled();
	await expect(panel.getByRole('button', { name: 'Start' })).toBeDisabled();
	await expect(panel).toContainText('4 timers is the most');
	await expect(page.locator('header .timer')).toContainText('+3 more');
});

test('+1 min adds a minute and Stop removes the timer, in the panel and the header', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	await panel.getByRole('button', { name: '5 min', exact: true }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(2);
	// Soonest first: the 5 minutes.
	await panel.getByRole('button', { name: 'Add a minute to 5 min timer' }).click();
	await expect(page.locator('header .timer')).toContainText('6:00');
	await panel.getByRole('button', { name: 'Stop 6 min timer' }).click();
	await expect(panel.getByTestId('running-timer')).toHaveCount(1);
	await expect(page.locator('header .timer')).toContainText('10:00');
	await expect(page.locator('header .timer')).not.toContainText('more');
	await panel.getByRole('button', { name: 'Stop 10 min timer' }).click();
	await expect(page.locator('header .timer')).toHaveText(/Timer/);
	await expect(panel).toContainText('Nothing running');
});

test('a running timer is still there after a reload, with the right time left', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '10 min', exact: true }).click();
	await expect(page.locator('header .timer')).toContainText('10:00');
	await page.clock.setFixedTime(at(2));
	await page.reload();
	await expect(page.locator('header .timer')).toContainText('8:00');
	await expect(page.locator('header .timer')).toContainText('10 min timer');
});

test('a timer at zero shows Done in the header and the panel until Stop', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: '1 min', exact: true }).click();
	await page.clock.setFixedTime(at(3));
	await expect(page.locator('header .timer')).toContainText('Done');
	await page.reload();
	await expect(page.locator('header .timer')).toContainText('Done');
	// Three minutes untouched closed the panel, as it should; it shows Done too.
	await expect(panel).toBeHidden();
	await openPanel(page);
	await expect(panel.getByTestId('running-timer')).toContainText('Done');
	await page.getByRole('button', { name: 'Stop 1 min timer' }).click();
	await expect(page.locator('header .timer')).not.toContainText('Done');
});

test.describe('the panel closes', () => {
	test('with Close', async ({ page }) => {
		await page.goto('/');
		const panel = await openPanel(page);
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('when tapped outside it', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.mouse.click(40, 540);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('after two minutes untouched', async ({ page }) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/');
		await openPanel(page);
		await page.clock.fastForward('01:50');
		await expect(page.getByRole('dialog', { name: 'Timers' })).toBeVisible();
		await page.clock.fastForward('00:15');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('on going to Sleep', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.clock.setFixedTime(new Date('2026-10-28T23:00:00Z'));
		await expect(page.getByRole('button', { name: 'Wake the Hub' })).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('on changing view', async ({ page }) => {
		await page.goto('/');
		await openPanel(page);
		await page.evaluate(() => document.querySelector<HTMLElement>('a[href="/week"]')?.click());
		await expect(page).toHaveURL(/\/week$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
});

test('the header keeps the heating and weather whole beside a long name', async ({ page, request }) => {
	await request.post('/api/timers', { data: { minutes: 12, name: 'Roast potatoes, oven' } });
	await request.post('/api/timers', { data: { minutes: 25, name: 'Eggs' } });
	await page.goto('/');
	const header = page.locator('header');
	await expect(header.locator('.timer')).toContainText('+1 more');
	await expect(header).toContainText('Heating to 21°');
	await expect(header).toContainText('Rain 70% next 3 hours');
	const [timer, heating] = await Promise.all([
		header.locator('.timer').boundingBox(),
		header.locator('.heating').boundingBox()
	]);
	expect(timer!.x + timer!.width).toBeLessThanOrEqual(heating!.x);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-header-long-name.png');
});

test('the Timers panel, in the Day and Evening themes, as in mockup C', async ({ page, request }) => {
	await request.post('/api/timers', { data: { minutes: 10, name: 'Pasta' } });
	await request.post('/api/timers', { data: { minutes: 30, name: 'Oven' } });
	await page.goto('/');
	await openPanel(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-panel.png');
	await page.goto('/?theme=evening');
	await openPanel(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('timer-panel-evening.png');
});

test('a timer is 1 to 180 whole minutes, and a name 20 characters at most', async ({ request }) => {
	for (const data of [{ minutes: 0 }, { minutes: 181 }, { minutes: 2.5 }, { minutes: '5' }, {}]) {
		expect((await request.post('/api/timers', { data })).status()).toBe(400);
	}
	expect((await request.post('/api/timers', { data: { minutes: 5, name: 'x'.repeat(21) } })).status()).toBe(400);
	expect((await request.delete('/api/timers/99999', { headers: { origin: TIMERS_URL } })).status()).toBe(404);
});
