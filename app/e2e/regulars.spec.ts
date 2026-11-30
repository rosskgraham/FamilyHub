import { expect, test, type Page } from '@playwright/test';
import { NOW } from '../playwright.config.ts';

// Regulars in the Shopping Section (AB#110). The sample regulars and list are shared by every test, and the screenshot
// tests run alongside these, so changes are caught here rather than sent: each test checks what the screen sends.
async function catchChanges(page: Page) {
	const sent: unknown[] = [];
	await page.route('/api/shopping/regulars', async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		sent.push(route.request().postDataJSON());
		await route.fulfill({ json: { ok: true } });
	});
	return sent;
}

async function openRegulars(page: Page) {
	await page.goto('/shopping', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Quick Add' }).click();
	const panel = page.getByRole('dialog', { name: 'Quick Add' });
	await expect(panel.getByRole('button', { name: 'Bread', exact: true })).toBeVisible();
	return panel;
}

async function pressLong(page: Page, name: string) {
	const tile = page.getByRole('button', { name, exact: true });
	await tile.scrollIntoViewIfNeeded();
	const box = (await tile.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(NOW));
});

const plannedList = (page: Page) => page.getByRole('list', { name: 'For planned meals' });
const regularsList = (page: Page) => page.getByRole('list', { name: 'Regulars' });
/** A planned ingredient's tile, named by the ingredient then its meal and day. */
const plannedTile = (page: Page, name: string) =>
	plannedList(page)
		.getByRole('button', { name: `${name}, `, exact: false })
		.first();

test('Quick Add beside Add item opens the planned meals’ ingredients, then up to 24 regulars, nothing ticked', async ({
	page
}) => {
	await page.goto('/shopping', { waitUntil: 'networkidle' });
	await expect(page.getByRole('button', { name: 'Add item' })).toBeVisible();
	await page.getByRole('button', { name: 'Quick Add' }).click();

	const panel = page.getByRole('dialog', { name: 'Quick Add' });
	await expect(panel.getByRole('heading')).toHaveText(['Quick Add', 'For planned meals', 'Regulars']);
	await expect(regularsList(page).getByRole('button').first()).toHaveAccessibleName('Bread');
	expect(await regularsList(page).getByRole('button').count()).toBeLessThanOrEqual(24);
	await expect(panel.locator('[aria-pressed="true"]')).toHaveCount(0);
	// Cheddar is a regular and in planned meals, but it's on the sample list already.
	await expect(panel.getByRole('button', { name: /^Cheddar/i })).toHaveCount(0);
	await expect(panel.getByRole('button', { name: 'Add to Shopping' })).toBeDisabled();
});

// The sample plan, from the tests' clock (Wednesday 28 October): Fajitas tonight, Takeaway (no ingredients) tomorrow,
// Chilli con carne on Friday, Spaghetti bolognese on Sunday and Fish pie on Monday. The sample list has Milk and
// Cheddar to get.
test('the planned meals’ ingredients not on the list come first, by day, each once, with its meal and day', async ({
	page
}) => {
	await openRegulars(page);
	const labels = () =>
		plannedList(page)
			.getByRole('button')
			.evaluateAll((tiles) => tiles.map((t) => t.ariaLabel));
	await expect
		.poll(labels)
		.toEqual([
			...['chicken breasts', 'peppers', 'onions', 'wraps', 'fajita seasoning', 'salsa', 'sour cream'].map(
				(name) => `${name}, Tonight · Fajitas`
			),
			...['beef mince', 'kidney beans', 'chopped tomatoes', 'rice'].map((name) => `${name}, Fri · Chilli con carne`),
			...['spaghetti', 'garlic', 'parmesan'].map((name) => `${name}, Sun · Spaghetti bolognese`),
			...['fish pie mix', 'potatoes', 'butter', 'peas'].map((name) => `${name}, Mon · Fish pie`)
		]);
	// Regulars that are planned ingredients show only in the meals group.
	for (const name of ['Chicken breasts', 'Onions', 'Potatoes', 'Butter'])
		await expect(regularsList(page).getByRole('button', { name, exact: true })).toHaveCount(0);
});

/**
 * How much of the row cut by the bottom of the panel's scrolling groups shows, as a share of its height: 0 when the
 * bottom falls between rows, so nothing hints there's more below.
 */
const peeking = (page: Page) =>
	page.locator('.groups').evaluate((groups) => {
		const bottom = groups.getBoundingClientRect().bottom;
		const cut = [...groups.querySelectorAll('li')]
			.map((li) => li.getBoundingClientRect())
			.find((tile) => tile.top < bottom && tile.bottom > bottom);
		return cut ? (bottom - cut.top) / cut.height : 0;
	});

test('when there’s more below, part of the next row shows, so it’s clear the panel scrolls', async ({ page }) => {
	await openRegulars(page);
	// The sample plan's 18 ingredients and 20 regulars.
	expect(await peeking(page)).toBeGreaterThan(0.2);
	expect(await peeking(page)).toBeLessThan(0.5);

	const planned = Array.from({ length: 30 }, (_, i) => ({ name: `ingredient ${i + 1}`, for: 'Tonight · Big dinner' }));
	await page.route('/api/shopping/regulars', (route) =>
		route.fulfill({ json: { planned, names: ['Bread'], offline: false } })
	);
	await page.getByRole('button', { name: 'Cancel' }).click();
	await page.getByRole('button', { name: 'Quick Add' }).click();
	await expect(plannedList(page).getByRole('button')).toHaveCount(30);
	expect(await peeking(page)).toBeGreaterThan(0.2);
	expect(await peeking(page)).toBeLessThan(0.5);
	await expect(page.getByRole('button', { name: 'Add to Shopping' })).toBeInViewport();
});

test('every planned ingredient shows, the panel scrolls, and the regulars stay at 24', async ({ page }) => {
	const planned = Array.from({ length: 30 }, (_, i) => ({ name: `ingredient ${i + 1}`, for: 'Tonight · Big dinner' }));
	const names = Array.from({ length: 24 }, (_, i) => (i === 0 ? 'Bread' : `Regular ${i + 1}`));
	await page.route('/api/shopping/regulars', (route) => route.fulfill({ json: { planned, names, offline: false } }));
	await openRegulars(page);

	await expect(plannedList(page).getByRole('button')).toHaveCount(30);
	await expect(regularsList(page).getByRole('button')).toHaveCount(24);
	const last = regularsList(page).getByRole('button', { name: 'Regular 24', exact: true });
	await expect(last).not.toBeInViewport();
	await last.scrollIntoViewIfNeeded();
	await expect(last).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: 'Add to Shopping' })).toBeInViewport();
});

test('with nothing planned, the panel shows only the regulars, with no empty group', async ({ page }) => {
	await page.route('/api/shopping/regulars', async (route) => {
		const answer = await (await route.fetch()).json();
		await route.fulfill({ json: { ...answer, planned: [] } });
	});
	const panel = await openRegulars(page);

	await expect(panel.getByRole('heading')).toHaveText(['Quick Add']);
	const offered = (await (await page.request.get('/api/shopping/regulars')).json()).names.length;
	await expect(panel.getByText('For planned meals')).toHaveCount(0);
	await expect(panel.getByRole('list')).toHaveCount(1);
	await expect(regularsList(page).getByRole('button')).toHaveCount(offered);
});

test('ticking two planned ingredients and Add 2 adds both; a long press on one doesn’t offer Don’t suggest', async ({
	page
}) => {
	const sent = await catchChanges(page);
	await openRegulars(page);
	const wraps = plannedTile(page, 'wraps');
	const box = (await wraps.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(1_000);
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await page.mouse.up();
	// Held or tapped, it's ticked.
	await expect(wraps).toHaveAttribute('aria-pressed', 'true');
	await plannedTile(page, 'chicken breasts').click();

	await page.getByRole('button', { name: 'Add 2 to Shopping' }).click();

	// In the order the panel shows them.
	await expect.poll(() => sent).toEqual([{ action: 'add', names: ['chicken breasts', 'wraps'] }]);
	await expect(page.getByRole('status')).toHaveText('Added 2 to Shopping');
});

test('ticking three and Add 3 adds them, closes the panel and says so', async ({ page }) => {
	const sent = await catchChanges(page);
	const panel = await openRegulars(page);
	for (const name of ['Kitchen roll', 'Bread', 'Cereal'])
		await panel.getByRole('button', { name, exact: true }).click();
	await expect(panel.getByRole('button', { name: 'Bread', exact: true })).toHaveAttribute('aria-pressed', 'true');

	await panel.getByRole('button', { name: 'Add 3 to Shopping' }).click();

	// In the order the panel shows them, best first.
	await expect.poll(() => sent).toEqual([{ action: 'add', names: ['Bread', 'Kitchen roll', 'Cereal'] }]);
	await expect(panel).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveText('Added 3 to Shopping');
});

test('a tile ticked twice is unticked, and Cancel adds nothing', async ({ page }) => {
	const sent = await catchChanges(page);
	const panel = await openRegulars(page);
	const bread = panel.getByRole('button', { name: 'Bread', exact: true });
	await bread.click();
	await bread.click();
	await expect(bread).toHaveAttribute('aria-pressed', 'false');
	await panel.getByRole('button', { name: 'Apples', exact: true }).click();

	await panel.getByRole('button', { name: 'Cancel' }).click();

	await expect(panel).toHaveCount(0);
	expect(sent).toEqual([]);
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('a long press asks before stopping a suggestion, and Stop suggesting sends it and takes it out', async ({
	page
}) => {
	const sent = await catchChanges(page);
	const panel = await openRegulars(page);
	await pressLong(page, 'Kitchen roll');

	const ask = page.getByRole('alertdialog');
	await expect(ask).toContainText('Stop suggesting Kitchen roll?');
	// A long press never ticks it as well.
	await expect(panel.getByRole('button', { name: 'Kitchen roll', exact: true })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await ask.getByRole('button', { name: 'Stop suggesting' }).click();

	await expect.poll(() => sent).toEqual([{ action: 'dont_suggest', name: 'Kitchen roll' }]);
	await expect(panel.getByRole('button', { name: 'Kitchen roll', exact: true })).toHaveCount(0);
	await expect(ask).toHaveCount(0);
});

test('Keep closes the question without changing anything', async ({ page }) => {
	const sent = await catchChanges(page);
	const panel = await openRegulars(page);
	await pressLong(page, 'Kitchen roll');

	await page.getByRole('alertdialog').getByRole('button', { name: 'Keep' }).click();

	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(panel.getByRole('button', { name: 'Kitchen roll', exact: true })).toBeVisible();
	expect(sent).toEqual([]);
});

test('with no regulars yet, the panel says there’s nothing to suggest, and Add item still works', async ({ page }) => {
	await page.route('/api/shopping/regulars', (route) => route.fulfill({ json: { names: [], offline: false } }));
	await page.goto('/shopping', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Quick Add' }).click();

	const panel = page.getByRole('dialog', { name: 'Quick Add' });
	await expect(panel.getByText('Nothing to suggest yet')).toBeVisible();
	await expect(panel.getByRole('button', { name: 'Add to Shopping' })).toBeDisabled();
	await panel.getByRole('button', { name: 'Cancel' }).click();

	await page.getByRole('button', { name: 'Add item' }).click();
	await expect(page.getByRole('textbox', { name: 'New item' })).toBeFocused();
});

test('offline, the panel shows the last regulars fetched and says so', async ({ page }) => {
	await page.route('/api/shopping/regulars', (route) =>
		route.fulfill({ json: { names: ['Bread', 'Apples'], offline: true } })
	);
	const panel = await openRegulars(page);
	await expect(panel.getByText('Offline · the last ones fetched')).toBeVisible();
	await expect(panel.getByRole('list').getByRole('button')).toHaveCount(2);
});

// The panel with the sample plan's ingredients first and three ticked, as on the mockup's board C (AB#107), in each
// theme.
for (const theme of ['day', 'evening']) {
	test(`the Quick Add panel in the ${theme === 'day' ? 'Day' : 'Evening'} theme`, async ({ page }) => {
		await page.goto(`/shopping?theme=${theme}`, { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Quick Add' }).click();
		const panel = page.getByRole('dialog', { name: 'Quick Add' });
		for (const name of ['chicken breasts', 'peppers']) await plannedTile(page, name).click();
		await panel.getByRole('button', { name: 'Bread', exact: true }).click();
		// Scrolled to the top, however far ticking Bread scrolled it.
		await panel.locator('.groups').evaluate((groups) => groups.scrollTo(0, 0));
		await page.evaluate(() => document.fonts.ready);
		await expect(page).toHaveScreenshot(`regulars${theme === 'day' ? '' : '-evening'}.png`);
	});
}
