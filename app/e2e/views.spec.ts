import { expect, test } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

const views = [
	{ name: 'today', path: '/' },
	{ name: 'day', path: '/day' },
	// A busy Saturday, with more Events than fit.
	{ name: 'day-busy', path: '/day?date=2026-10-31' },
	{ name: 'week', path: '/week' },
	{ name: 'shopping', path: '/shopping' },
	{ name: 'meals', path: '/meals' },
	{ name: 'todos', path: '/todos' },
	{ name: 'energy', path: '/energy' },
	{ name: 'car', path: '/car' },
	// Its other cases (AB#219): charging in a Smart-charging slot, unlocked with things open, and nothing known.
	{ name: 'car-charging', path: '/car?car=charging' },
	{ name: 'car-open', path: '/car?car=open' },
	{ name: 'car-unknown', path: '/car?car=unknown' },
	// The Mileage tile's other cases (AB#223): over pace, and too early to say where it's heading.
	{ name: 'car-over-pace', path: '/car?car=over' },
	{ name: 'car-early', path: '/car?car=early' },
	{ name: 'ideas', path: '/ideas' },
	// More ideas than fit, some too long for one line (AB#116).
	{ name: 'ideas-many', path: '/ideas?ideas=many' },
	// The Hub's own error page, which a page that can't load shows too.
	{ name: 'not-found', path: '/no-such-page' }
];

for (const { name, path } of views) {
	test(`${name} view`, async ({ page }) => {
		await page.goto(path);
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`${name}.png`);
	});

	// The same view after sunset.
	test(`${name} view in the Evening theme`, async ({ page }) => {
		await page.goto(`${path}${path.includes('?') ? '&' : '?'}theme=evening`);
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`${name}-evening.png`);
	});
}
