import { expect, test } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

// A slow page, such as Settings while Google is slow, mustn't make its button look dead (AB#61). Each page's data is
// held back until the tapped button has been seen marked.
for (const { name, path } of [
	{ name: 'Settings', path: '/settings' },
	{ name: 'Energy', path: '/energy' }
]) {
	test(`a tap on ${name} marks its button at once, until its page shows`, async ({ page }) => {
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route(`**${path}/__data.json*`, async (route) => {
			await held;
			await route.continue();
		});

		await page.goto('/');
		const today = page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Today' });
		const button = page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name });
		await button.click();

		// Still on Today, with the tapped button marked.
		await expect(button).toHaveAttribute('aria-busy', 'true');
		await expect(page).toHaveURL('/');
		await expect(today).toHaveAttribute('aria-current', 'page');

		release();
		await expect(page).toHaveURL(path);
		await expect(button).toHaveAttribute('aria-current', 'page');
		await expect(button).not.toHaveAttribute('aria-busy');
	});
}

// As mockup A: the cog marked, with Today still on screen while Settings is on its way.
for (const { theme, query, shot } of [
	{ theme: 'Day', query: '', shot: 'cog-tapped.png' },
	{ theme: 'Evening', query: '?theme=evening', shot: 'cog-tapped-evening.png' }
]) {
	test(`the tapped cog, while Settings is on its way, in the ${theme} theme`, async ({ page }) => {
		// Settings' data never comes.
		await page.route('**/settings/__data.json*', () => {});
		await page.goto(`/${query}`);
		const cog = page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Settings' });
		await cog.click();
		await expect(cog).toHaveAttribute('aria-busy', 'true');
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(shot);
	});
}
