import { expect, test, type Locator, type Page } from '@playwright/test';
import { NO_NEST_URL, NOW } from '../playwright.config.ts';

// The Shopping list A–Z, and a new item flashing in its place (AB#124). The first test reads the sample list the
// screenshot tests share, without changing it. The rest add items for real on the second Hub, whose list and settings
// no other test changes (the third's Sleep hours change under them), with names of their own.
const rows = (page: Page) => page.locator('section.shopping li');
const row = (page: Page, text: string) => rows(page).filter({ hasText: text });
const flashing = (page: Page) => page.locator('section.shopping li.flash');
const texts = (page: Page) => page.locator('section.shopping li .text').allInnerTexts();
const unique = () => Math.random().toString(36).slice(2, 7);
// Only a test's own items, named with its unique() tag: the same test repeated on another worker adds to the same list.
const ours = (items: Locator, tag: string) => items.filter({ hasText: tag });

test('the sample list is A–Z, still to get first, ticked off after, and nothing flashes when it loads', async ({
	page
}) => {
	await page.clock.setFixedTime(new Date(NOW));
	await page.goto('/shopping', { waitUntil: 'networkidle' });
	expect(await texts(page)).toEqual([
		'Bananas',
		'Cheddar',
		'Eggs',
		'Lunchbox snacks',
		'Milk',
		'Washing-up liquid',
		'Wholemeal bread'
	]);
	await expect(row(page, 'Wholemeal bread').getByRole('button')).toHaveAttribute('aria-pressed', 'true');
	await expect(flashing(page)).toHaveCount(0);
});

test.describe('on a Hub whose list changes', () => {
	test.use({ baseURL: NO_NEST_URL });

	test('an item added at the Hub goes into its A–Z place at once, pending until saved, and flashes there', async ({
		page
	}) => {
		await page.clock.install({ time: new Date(NOW) });
		const name = `Carrots ${unique()}`;
		// The add waits until the test lets it through, so the pending item can be seen.
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route('/api/shopping', async (route) => {
			await held;
			await route.continue();
		});
		await page.goto('/shopping', { waitUntil: 'networkidle' });

		await page.getByRole('button', { name: 'Add item' }).click();
		await page.getByRole('textbox', { name: 'New item' }).fill(name);
		await page.locator('form.add').getByRole('button', { name: 'Add', exact: true }).click();

		const list = await texts(page);
		expect(list.slice(list.indexOf('Bananas'), list.indexOf('Bananas') + 3)).toEqual(['Bananas', name, 'Cheddar']);
		await expect(row(page, name).getByRole('button')).toHaveClass(/pending/);
		await expect(row(page, name)).toHaveClass(/flash/);

		release();
		await expect(row(page, name).getByRole('button')).not.toHaveClass(/pending/);
		await expect(row(page, name)).toHaveCount(1);
		// Saved, it's the same flash carrying on, not a second one.
		await expect(row(page, name)).toHaveClass(/flash/);

		await page.clock.runFor(2_100);
		await expect(flashing(page)).toHaveCount(0);
	});

	test('an item added on a phone flashes, scrolled into view first, and nothing flashes when the list reloads', async ({
		page,
		request
	}) => {
		await page.clock.install({ time: new Date(NOW) });
		// Enough items that the list runs past its three columns, so the new one's place is out of view.
		const tag = unique();
		for (let i = 1; i <= 22; i++) {
			const text = `Filler ${tag} ${String(i).padStart(2, '0')}`;
			await request.post(`${NO_NEST_URL}/api/shopping`, { data: { action: 'add', text } });
		}
		await page.goto('/shopping', { waitUntil: 'networkidle' });
		await expect(flashing(page)).toHaveCount(0);

		const name = `Zucchini ${tag}`;
		await request.post(`${NO_NEST_URL}/api/shopping`, { data: { action: 'add', text: name } });
		// The screen checks for changes every minute.
		await page.clock.runFor(60_000);

		await expect(row(page, name)).toHaveClass(/flash/);
		await expect(ours(flashing(page), tag)).toHaveCount(1);
		// All but a pixel's sliver: the columns sit at fractional offsets, and Chromium scrolls by whole pixels (AB#130).
		await expect(row(page, name)).toBeInViewport({ ratio: 0.99 });
		expect(await page.locator('section.shopping ul').evaluate((ul) => ul.scrollLeft)).toBeGreaterThan(0);

		await page.clock.runFor(2_100);
		await expect(flashing(page)).toHaveCount(0);

		// The next check finds the same list, so nothing flashes again; nor when the page loads afresh. Touched first, as
		// two minutes untouched would take the Hub back to the Today view, racing the reload (AB#130).
		await page.getByRole('heading', { name: 'Shopping' }).click();
		await page.clock.runFor(60_000);
		await expect(page).toHaveURL(/\/shopping$/);
		await expect(ours(flashing(page), tag)).toHaveCount(0);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(row(page, name)).toHaveCount(1);
		await expect(flashing(page)).toHaveCount(0);
	});

	test('items added from Quick Add flash in their places', async ({ page }) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/shopping', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Quick Add' }).click();
		const panel = page.getByRole('dialog', { name: 'Quick Add' });
		for (const name of ['Tea bags', 'Apples']) await panel.getByRole('button', { name, exact: true }).click();
		await panel.getByRole('button', { name: 'Add 2 to Shopping' }).click();

		await expect(row(page, 'Tea bags')).toHaveClass(/flash/);
		await expect(row(page, 'Apples')).toHaveClass(/flash/);
		await expect(flashing(page)).toHaveCount(2);
		expect((await texts(page))[0]).toBe('Apples');

		await page.clock.runFor(2_100);
		await expect(flashing(page)).toHaveCount(0);
	});
});
