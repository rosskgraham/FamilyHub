import { expect, test, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// About this Hub changes with every build. Hidden with a stylesheet rather than masked, as a mask is drawn over
// whatever's in front, such as the bottom bar, when Settings is scrolled.
const hideBuildDetails = (page: Page) => page.addStyleTag({ content: '.varies { visibility: hidden; }' });

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

// Every spec shares one data folder and runs at the same time, so these never leave the 12-hour clock chosen: it
// would change other tests' screenshots. The 12-hour format itself is tested in src/lib/time.test.ts.

test('the gear in the bottom bar opens Settings', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Settings' }).click();
	await expect(page).toHaveURL('/settings');
	await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
});

test('Settings shows the 24-hour clock chosen, by default', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('button', { name: /24-hour/ })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('button', { name: /12-hour/ })).toHaveAttribute('aria-pressed', 'false');

	// Choosing it again saves without leaving the page.
	await page.getByRole('button', { name: /24-hour/ }).click();
	await expect(page).toHaveURL('/settings');
	await expect(page.getByRole('button', { name: /24-hour/ })).toHaveAttribute('aria-pressed', 'true');
});

// Light or Dark would change other tests' screenshots, so only Auto is ever chosen here. What each choice shows is
// tested in src/lib/theme.test.ts.
test('Settings shows the Auto theme chosen, by default', async ({ page }) => {
	await page.goto('/settings');
	const theme = page.getByRole('group', { name: 'Theme' });
	await expect(theme.getByRole('button', { name: /Auto/ })).toHaveAttribute('aria-pressed', 'true');
	await expect(theme.getByRole('button', { name: /Light/ })).toHaveAttribute('aria-pressed', 'false');
	await expect(theme.getByRole('button', { name: /Dark/ })).toHaveAttribute('aria-pressed', 'false');

	await theme.getByRole('button', { name: /Auto/ }).click();
	await expect(page).toHaveURL('/settings');
	await expect(theme.getByRole('button', { name: /Auto/ })).toHaveAttribute('aria-pressed', 'true');
});

test('Settings shows how warm the Pi is', async ({ page }) => {
	await page.goto('/settings');
	const about = page.getByRole('region', { name: 'About this Hub' });
	// The tests' pretend Pi is at 52.5 °C.
	await expect(about).toContainText('52.5 °C');
	await expect(about).toContainText('Fine without a fan.');
});

test('Settings shows the network the Hub is on', async ({ page }) => {
	await page.goto('/settings');
	const about = page.getByRole('region', { name: 'About this Hub' });
	// The tests' pretend Pi is on the home Wi-Fi.
	await expect(about).toContainText('Wi-Fi');
	await expect(about).toContainText('Home Wi-Fi · signal 72% · 192.168.0.240');
});

test('settings view', async ({ page }) => {
	await page.goto('/settings');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('settings.png');
});

test('sleep hours in Settings, as in the Lights out mockup A', async ({ page }) => {
	await page.goto('/settings');
	await page.getByRole('region', { name: 'Sleep' }).scrollIntoViewIfNeeded();
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('settings-sleep.png');
});

test('settings view in the Evening theme', async ({ page }) => {
	await page.goto('/settings?theme=evening');
	await hideBuildDetails(page);
	await page.evaluate(() => document.fonts.ready);
	await expect(page).toHaveScreenshot('settings-evening.png');
});

test('Settings says what version is running', async ({ page }) => {
	await page.goto('/settings');
	const about = page.getByRole('region', { name: 'About this Hub' });
	// The tests build the Hub without a release name.
	await expect(about).toContainText('Development build');
	await expect(about).toContainText('Running since');
	await expect(about).toContainText(/Node\.js\s*v\d+/);
});

test('Test sound in About this Hub plays the ring sound once', async ({ page }) => {
	// Counts the sounds: each one makes an AudioContext.
	await page.addInitScript(() => {
		const w = window as unknown as { sounds: number; AudioContext: typeof AudioContext };
		w.sounds = 0;
		const Real = w.AudioContext;
		w.AudioContext = class extends Real {
			constructor() {
				super();
				w.sounds++;
			}
		};
	});
	await page.goto('/settings');
	const about = page.getByRole('region', { name: 'About this Hub' });
	const sounds = () => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
	expect(await sounds()).toBe(0);
	await about.getByRole('button', { name: 'Test sound' }).click();
	expect(await sounds()).toBe(1);
});
