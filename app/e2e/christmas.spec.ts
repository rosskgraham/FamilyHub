import { expect, test, type Locator, type Page } from '@playwright/test';

// The countdown to Christmas in the header (AB#156). The header reads the browser's clock, so these fix it in December
// (the suite's own time is 28 October, when there is no countdown). The date logic is tested in src/lib/christmas.test.ts.
// While a timer runs it steps aside: that rule is tested there too, since the timers on the Hub's server are in October.

const on = (day: string) => new Date(`2026-12-${day}T12:00:00Z`);
const countdown = (page: Page): Locator => page.locator('header .countdown');

test('shows the days to Christmas between the Timer button and the heating, on every view', async ({ page }) => {
	await page.clock.setFixedTime(on('10'));
	for (const path of ['/', '/week', '/shopping', '/settings']) {
		await page.goto(path);
		const tree = page.getByRole('img', { name: '15 days to Christmas' });
		await expect(tree).toBeVisible();
		await expect(tree).toContainText('15');
		const [timer, box, heating] = await Promise.all([
			page.locator('header .timer').boundingBox(),
			tree.boundingBox(),
			page.locator('header .heating').boundingBox()
		]);
		expect(box!.x).toBeGreaterThanOrEqual(timer!.x + timer!.width);
		expect(box!.x + box!.width).toBeLessThanOrEqual(heating!.x);
	}
});

test('counts 24 on 1 December and 1 on Christmas Eve', async ({ page }) => {
	await page.clock.setFixedTime(on('01'));
	await page.goto('/');
	await expect(page.getByRole('img', { name: '24 days to Christmas' })).toContainText('24');
	await page.clock.setFixedTime(on('24'));
	await expect(page.getByRole('img', { name: '1 day to Christmas' })).toContainText('1');
});

test('on Christmas Day shows the tree with "Today"', async ({ page }) => {
	await page.clock.setFixedTime(on('25'));
	await page.goto('/');
	await expect(page.getByRole('img', { name: 'Christmas Day' })).toContainText('Today');
});

for (const [name, time] of [
	['the suite’s 28 October', new Date('2026-10-28T08:15:00Z')],
	['30 November', new Date('2026-11-30T23:59:00Z')],
	['26 December', on('26')]
] as const) {
	test(`is not there on ${name}`, async ({ page }) => {
		await page.clock.setFixedTime(time);
		await page.goto('/');
		await expect(page.locator('header .when')).toBeVisible();
		await expect(countdown(page)).toHaveCount(0);
	});
}

test('comes in at midnight on 1 December and goes at midnight on 26 December, with no reload', async ({ page }) => {
	await page.clock.install({ time: new Date('2026-11-30T23:59:55Z') });
	await page.goto('/');
	await expect(countdown(page)).toHaveCount(0);
	await page.clock.runFor(10_000);
	await expect(page.getByRole('img', { name: '24 days to Christmas' })).toBeVisible();
	await page.clock.setSystemTime(new Date('2026-12-25T23:59:55Z'));
	await expect(page.getByRole('img', { name: 'Christmas Day' })).toBeVisible();
	await page.clock.runFor(10_000);
	await expect(countdown(page)).toHaveCount(0);
});

test('is not tappable: tapping it opens nothing', async ({ page }) => {
	await page.clock.setFixedTime(on('10'));
	await page.goto('/');
	await countdown(page).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('button', { name: /Christmas/ })).toHaveCount(0);
});

test('with no room for it, it is not shown and nothing is squeezed', async ({ page }) => {
	// A Wednesday, with the Eco heating's long summary.
	await page.clock.setFixedTime(on('09'));
	await page.goto('/?heating=eco');
	await expect(page.locator('header .heating')).toContainText('Eco');
	await expect(countdown(page)).toBeHidden();
	const widths = () =>
		Promise.all(
			['.timer', '.heating', '.weather'].map(async (c) => (await page.locator(`header ${c}`).boundingBox())!.width)
		);
	const squeezed = await widths();
	await page.clock.setFixedTime(on('26'));
	await page.goto('/?heating=eco');
	await expect(page.locator('header .heating')).toContainText('Eco');
	expect(squeezed).toEqual(await widths());
});

test('on a Wednesday with the sample heating and weather it fits, as in mockup C', async ({ page }) => {
	await page.clock.setFixedTime(on('09'));
	await page.goto('/');
	await expect(page.getByRole('img', { name: '16 days to Christmas' })).toBeVisible();
	const [timer, heating] = await Promise.all([
		page.locator('header .timer').boundingBox(),
		page.locator('header .heating').boundingBox()
	]);
	expect(timer!.width).toBeLessThan(220);
	expect(heating!.x).toBeGreaterThan(0);
});

test('the header with the countdown, in the Day and Evening themes, as in mockups A and C', async ({ page }) => {
	await page.clock.setFixedTime(on('09'));
	for (const [theme, file] of [
		['', 'christmas-header-day.png'],
		['?theme=evening', 'christmas-header-evening.png']
	]) {
		await page.goto(`/${theme}`);
		await expect(countdown(page)).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		await expect(page.locator('header')).toHaveScreenshot(file);
	}
});
