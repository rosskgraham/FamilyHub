import { expect, test } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// The Weather panel, opened by tapping the weather in the header (AB#129). How Open-Meteo's answer becomes a forecast is
// tested in src/lib/server/weather; here it's the panel on the sample forecast, with the clock at NOW (08:15).

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

const openPanel = async (page: import('@playwright/test').Page) => {
	await page.getByRole('button', { name: 'Weather, open the forecast' }).click();
	const panel = page.getByRole('dialog', { name: 'Weather' });
	await expect(panel).toBeVisible();
	return panel;
};

test('with sample data, the panel shows now, the next 12 hours and the next 7 days, as in mockup A', async ({
	page
}) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await expect(panel).toContainText('11°');
	await expect(panel).toContainText('Light rain');
	await expect(panel).toContainText('High 13° · Low 8° · Sunset 16:40');

	const hours = panel.locator('.hours .cell');
	await expect(hours).toHaveCount(12);
	await expect(hours.first()).toContainText('09:00');
	await expect(hours.first()).toContainText('11°');
	await expect(hours.first()).toContainText('70%');
	await expect(hours.last()).toContainText('20:00');
	// Sunset is 16:40, so the dashed mark comes before 17:00.
	await expect(panel.locator('.hours .cell.sunset')).toHaveCount(1);
	await expect(panel.locator('.hours .cell.sunset')).toContainText('17:00');

	const days = panel.locator('.days .cell');
	await expect(days).toHaveCount(7);
	await expect(days.first()).toContainText('Today');
	await expect(days.nth(1)).toContainText('Thu 29');
	await expect(days.nth(1)).toContainText('14°');
	await expect(days.nth(2)).toContainText('Thunderstorm');
	await expect(days.last()).toContainText('Tue 3');

	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('weather-panel.png');
});

test('in the Evening theme', async ({ page }) => {
	await page.goto('/?theme=evening');
	await openPanel(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('weather-panel-evening.png');
});

test('rain chances of 40% or more are in the rain colour, lower ones dimmed', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	const colour = (text: string) =>
		panel
			.locator('.hours .r', { hasText: new RegExp(`^${text}$`) })
			.first()
			.evaluate((el) => getComputedStyle(el).color);
	const [wet, border, dry, ink] = await Promise.all([
		colour('70%'),
		colour('40%'),
		colour('30%'),
		panel.locator('h2').evaluate((el) => getComputedStyle(el).color)
	]);
	expect(wet).toBe('rgb(36, 86, 201)');
	expect(border).toBe(wet);
	expect(dry).not.toBe(wet);
	expect(dry).not.toBe(ink);
});

test('credits Open-Meteo and says when the forecast was updated', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await expect(panel).toContainText('Weather data by Open-Meteo.com');
	await expect(panel).toContainText('Updated 08:15');
});

test('opens from the header on other views too', async ({ page }) => {
	for (const path of ['/week', '/meals', '/settings']) {
		await page.goto(path);
		const panel = await openPanel(page);
		await expect(panel).toContainText('Next 12 hours');
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	}
});

test('closes with Close, with Escape, and when tapped outside it', async ({ page }) => {
	await page.goto('/');
	const panel = await openPanel(page);
	await panel.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await openPanel(page);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await openPanel(page);
	await page.mouse.click(40, 540);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('with no forecast, the header shows no weather and there is nothing to open', async ({ page }) => {
	await page.goto('/?weather=none');
	await expect(page.locator('header')).not.toContainText('Light rain');
	await expect(page.getByRole('button', { name: 'Weather, open the forecast' })).toHaveCount(0);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});
