import { expect, test, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// The Day view isn't in the bottom bar (AB#104): it's opened from the Today and Week views' overflow links and day
// headings, to show every Event on one day.

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW: Wednesday 28 October 2026.
	await page.clock.setFixedTime(new Date(NOW));
});

const views = (page: Page) => page.getByRole('navigation', { name: 'Views' });
const dayTitle = (page: Page) => page.locator('.day .label-title');

test('the bottom bar has no Day tab', async ({ page }) => {
	await page.goto('/');
	await expect(views(page).getByRole('link')).toHaveText([
		'Today',
		'Week',
		'Shopping',
		'Meals',
		'To-dos',
		'Chores',
		'Energy',
		'Car',
		'Games',
		'Ideas',
		'Photos',
		''
	]);
	await expect(views(page).getByRole('link', { name: 'Day', exact: true })).toHaveCount(0);
});

test('no tab is marked on the Day view', async ({ page }) => {
	await page.goto('/day?date=2026-10-31');
	await expect(dayTitle(page)).toHaveText('Saturday');
	await expect(views(page).locator('[aria-current="page"]')).toHaveCount(0);
});

test('"+N more today" on the Today view opens the whole of today', async ({ page }) => {
	// Before the school run, so all five of today's Events are still to come: one next, two rows and "+2 more today".
	await page.clock.setFixedTime(new Date('2026-10-28T07:00:00Z'));
	await page.goto('/');
	await page.getByRole('link', { name: '+2 more today' }).click();
	await expect(page).toHaveURL(/\/day$/);
	await expect(dayTitle(page)).toHaveText('Today');
	await expect(page.locator('.rows .row')).toHaveCount(5);
});

test('a day in Coming up opens that day, from its heading and its "+N more"', async ({ page }) => {
	await page.goto('/');
	await page.locator('.coming .day-head', { hasText: 'Fri' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-30$/);
	await expect(dayTitle(page)).toHaveText('Friday');

	await page.goto('/');
	await page.locator('.coming').getByRole('link', { name: '+10 more' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-31$/);
	await expect(dayTitle(page)).toHaveText('Saturday');
});

test('a day in the Week view opens that day, from its heading and its "+N more"', async ({ page }) => {
	await page.goto('/week');
	await page.locator('.columns .day .head', { hasText: 'Thu' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-29$/);
	await expect(dayTitle(page)).toHaveText('Tomorrow');

	await page.goto('/week');
	await page.locator('.columns .day').nth(3).locator('a.more').click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-31$/);
	await expect(dayTitle(page)).toHaveText('Saturday');
});

test('the arrows step a day either way, and Back to today opens the Today view', async ({ page }) => {
	await page.goto('/day');
	await expect(dayTitle(page)).toHaveText('Today');
	await expect(page.getByRole('link', { name: 'Back to today' })).toHaveCount(0);

	await page.getByRole('link', { name: 'Previous day' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-27$/);
	await expect(dayTitle(page)).toHaveText('Yesterday');

	await page.getByRole('link', { name: 'Previous day' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-26$/);

	// Each step waits for the day before it: an arrow's link is the shown day's, so a tap before the last step lands
	// would go to the same day again (AB#130).
	await page.getByRole('link', { name: 'Next day' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-27$/);
	await page.getByRole('link', { name: 'Next day' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-28$/);
	await page.getByRole('link', { name: 'Next day' }).click();
	await expect(page).toHaveURL(/\/day\?date=2026-10-29$/);
	await expect(dayTitle(page)).toHaveText('Tomorrow');

	await page.getByRole('link', { name: 'Back to today' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByText('Coming up')).toBeVisible();
});
