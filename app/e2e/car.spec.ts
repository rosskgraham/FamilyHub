// The Car page (AB#219). Its screenshots are in views.spec.ts.
import { expect, test, type Page } from '@playwright/test';
import { NO_OCTOPUS_URL, NOW, PRETEND_CAR_URL } from '../playwright.config.ts';

test.beforeEach(async ({ page }) => {
	// The browser's clock, to match the server's HUB_NOW.
	await page.clock.setFixedTime(new Date(NOW));
});

test('tapping the car on the Energy card opens the Car page, and the rest of the card opens Energy', async ({
	page
}) => {
	await page.goto('/');
	const card = page.locator('.card').filter({ has: page.locator('a[href="/energy"]') });
	const car = card.getByRole('link', { name: 'Car plugged in, battery 80%, range 194 miles' });
	const target = (await car.boundingBox())!;
	expect(target.height).toBeGreaterThanOrEqual(64);
	expect(target.width).toBeGreaterThanOrEqual(64);

	// The far corners of the car's target are the car's too.
	for (const position of [
		{ x: 4, y: 4 },
		{ x: target.width - 4, y: target.height - 4 }
	]) {
		await page.goto('/');
		await car.click({ position });
		await expect(page).toHaveURL('/car');
	}
	await expect(page.getByRole('heading', { name: 'Family car' })).toBeVisible();

	// The title, a figure, the slot, and the card's own edge.
	for (const part of ['.title', '.big', '.cheap', null]) {
		await page.goto('/');
		await page.evaluate(() => document.fonts.ready);
		const box = (await card.boundingBox())!;
		const within = part ? (await card.locator(part).first().boundingBox())! : null;
		const position = within
			? { x: within.x - box.x + 20, y: within.y - box.y + within.height / 2 }
			: { x: box.width / 2, y: box.height - 4 };
		await card.click({ position });
		await expect(page).toHaveURL('/energy');
	}
});

test.describe('with real data and no Škoda key', () => {
	test.use({ baseURL: NO_OCTOPUS_URL });

	test('the Car tab still shows, and the page says the car isn’t set up', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Car' }).click();
		await expect(page.getByRole('heading', { name: 'The car isn’t set up' })).toBeVisible();
		await expect(page.getByText('128')).toHaveCount(0);
		await page.evaluate(() => document.fonts.ready);
		await expect(page.locator('main')).toHaveScreenshot('car-not-set-up.png');
	});
});

test.describe('with a pretend Škoda', () => {
	test.use({ baseURL: PRETEND_CAR_URL });

	test('the page shows its picture and figures, and says what it left out', async ({ page }) => {
		const picture = page.getByRole('img', { name: 'The car' });
		// The first page starts the picture's fetch; a later one shows it.
		await expect(async () => {
			await page.goto('/car');
			await expect(picture).toHaveAttribute('src', /^\/api\/car\/picture\?/, { timeout: 1000 });
		}).toPass();
		await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
		await expect(page.getByRole('heading', { name: 'Pretend car' })).toBeVisible();
		await expect(page.locator('.mileage')).toContainText('7,288 miles');
		await expect(page.locator('.mileage')).toContainText('Updated 27 Oct, 18:03');
		await expect(page.locator('.climate')).toContainText('Not known');
		await expect(page.locator('.lock')).toHaveText('Lock not known');
		expect(await page.content()).not.toContain('ZZ99');
	});
});

/** One of the messages beside the tabs, as the page's data has it. */
type Status = { kind: string; reason?: string; updatedAt?: string; setUp?: boolean };

/** Answers the next page's data with another message in it, in the 12-hour clock, which is longer. */
async function withMessage(page: Page, status: Status) {
	await page.route('**/car/__data.json*', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		// SvelteKit sends each part's data as one flat list: the first item says where each field's value is in it.
		const list = body.nodes[0].data as unknown[];
		const fields = list[0] as Record<string, number>;
		const add = (value: unknown) => list.push(value) - 1;
		fields.clockFormat = add('12h');
		fields.calendarStatus = add(Object.fromEntries(Object.entries(status).map(([key, value]) => [key, add(value)])));
		await route.fulfill({ response, json: body });
	});
	// Leaving the theme behind has the client ask for the layout's data again.
	await page.goto('/?theme=day');
	await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Car' }).click();
	await expect(page).toHaveURL('/car');
}

for (const { name, status, text } of [
	{ name: 'sample', status: { kind: 'sample', setUp: false }, text: 'Sample data · set up Google' },
	{ name: 'sign-in', status: { kind: 'stale', reason: 'sign-in' }, text: 'Calendar needs signing in again' },
	{
		name: 'offline',
		status: { kind: 'stale', reason: 'offline', updatedAt: '2026-10-28T12:45:00Z' },
		text: 'Offline · last updated 12:45 pm'
	},
	{ name: 'updated', status: { kind: 'live', updatedAt: '2026-10-28T12:45:00Z' }, text: 'Updated 12:45 pm' }
]) {
	test(`all eleven tabs and Settings fit beside “${text}”`, async ({ page }) => {
		await withMessage(page, status);
		const footer = page.locator('footer');
		const message = footer.getByText(text);
		await expect(message).toBeVisible();
		const nav = footer.getByRole('navigation', { name: 'Views' });
		await expect(nav.getByRole('link')).toHaveCount(12);
		await expect(nav.getByRole('link').nth(7)).toHaveText('Car');
		const [tabs, beside, all] = [await nav.boundingBox(), await message.boundingBox(), await footer.boundingBox()];
		expect(beside!.x - (tabs!.x + tabs!.width)).toBeGreaterThan(24);
		expect(beside!.x + beside!.width).toBeLessThanOrEqual(all!.x + all!.width + 0.5);
		// One line each, with no tab squeezed or its name wider than it.
		expect(beside!.height).toBe(56);
		for (const tab of await nav.getByRole('link').all())
			expect(await tab.evaluate((a) => a.scrollWidth <= a.clientWidth && a.clientWidth >= 80)).toBe(true);
		await page.evaluate(() => document.fonts.ready);
		await expect(footer).toHaveScreenshot(`car-tabs-${name}.png`);
	});
}
