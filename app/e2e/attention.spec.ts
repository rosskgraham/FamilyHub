import { expect, test, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// What needs Ross (AB#71): a count on the Settings cog, and Settings' Needs attention card. The tests' Hub has
// nothing to flag, so the lists here are the sample ones `?attention=` shows, as in design/mockups/attention.

// About this Hub changes with every build, as in settings.spec.ts.
const hideBuildDetails = (page: Page) => page.addStyleTag({ content: '.varies { visibility: hidden; }' });
const cog = (page: Page) => page.getByRole('link', { name: /^Settings/ });

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

test('with nothing to flag, the cog has no count and Settings no Needs attention card', async ({ page }) => {
	await page.goto('/week');
	await expect(cog(page)).toHaveAccessibleName('Settings');
	await expect(cog(page).locator('.count')).toHaveCount(0);
	await cog(page).click();
	await expect(page).toHaveURL('/settings');
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Needs attention' })).toHaveCount(0);
});

test('tapping the cog lands on the Needs attention card, first in Settings', async ({ page }) => {
	await page.goto('/week?attention=sign-in');
	await expect(cog(page)).toHaveAccessibleName('Settings, 2 things need attention');
	await cog(page).click();
	await expect(page).toHaveURL('/settings?attention=sign-in');
	const card = page.getByRole('region', { name: 'Needs attention' });
	await expect(card).toBeInViewport();
	await expect(card.getByRole('listitem')).toHaveText([
		/Google needs signing in again.*Since yesterday 21:14/,
		/The Pi is warm: 74 °C.*Since 07:40/
	]);
	// Above the first of Settings' own rows.
	const clock = page.getByRole('heading', { name: 'Clock' });
	expect((await card.boundingBox())!.y).toBeLessThan((await clock.boundingBox())!.y);
});

test('every source failing together is one item', async ({ page }) => {
	await page.goto('/settings?attention=offline');
	await expect(page.getByRole('region', { name: 'Needs attention' }).getByRole('listitem')).toHaveText([
		/Can’t reach the internet.*Since 07:02/
	]);
	await expect(cog(page)).toHaveAccessibleName('Settings, 1 thing needs attention');
});

test('a red count on the cog when something needs doing, as in mockup A', async ({ page }) => {
	await page.goto('/week?attention=sign-in');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-week.png');
});

test('an amber count when everything only needs watching, as in mockup D', async ({ page }) => {
	await page.goto('/week?attention=warm&theme=evening');
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-week-evening.png');
});

test('Settings opens with Needs attention, as in mockup B', async ({ page }) => {
	await page.goto('/settings?attention=sign-in');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-settings.png');
});

test('every source failing as one item, as in mockup C', async ({ page }) => {
	await page.goto('/settings?attention=offline');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-settings-offline.png');
});

test('the list in the Evening theme, as in mockup E', async ({ page }) => {
	await page.goto('/settings?attention=warm&theme=evening');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-settings-evening.png');
});

test('repeated internet drops are one amber item, saying how many and since when (AB#72)', async ({ page }) => {
	await page.goto('/week?attention=drops');
	await expect(cog(page)).toHaveAccessibleName('Settings, 1 thing needs attention');
	await cog(page).click();
	await expect(page.getByRole('region', { name: 'Needs attention' }).getByRole('listitem')).toHaveText([
		/The internet keeps dropping.*3 short drops.*Since 07:40/
	]);
});

test('repeated internet drops in Settings, in the Day theme', async ({ page }) => {
	await page.goto('/settings?attention=drops&theme=day');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-settings-drops.png');
});

test('repeated internet drops in Settings, in the Evening theme', async ({ page }) => {
	await page.goto('/settings?attention=drops&theme=evening');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('attention-settings-drops-evening.png');
});
