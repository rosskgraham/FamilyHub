// The Car page (AB#219). Its screenshots are in views.spec.ts.
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import {
	NO_OCTOPUS_URL,
	NOW,
	PRETEND_CAR_CLIMATE_URL,
	PRETEND_CAR_COMMANDS,
	PRETEND_CAR_NO_MAP_URL,
	PRETEND_CAR_URL
} from '../playwright.config.ts';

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

// Pre-heating (AB#220).
test.describe('pre-heating', () => {
	const climate = (page: Page) => page.locator('.climate');

	test.describe('with a pretend Škoda', () => {
		test.use({ baseURL: PRETEND_CAR_CLIMATE_URL });

		/** The commands the pretend Škoda has been sent. */
		const sent = () =>
			existsSync(PRETEND_CAR_COMMANDS)
				? readFileSync(PRETEND_CAR_COMMANDS, 'utf8')
						.trim()
						.split('\n')
						.map((line) => JSON.parse(line) as { command: string; body: unknown })
				: [];

		test('a tap does nothing, and holding for a second sends one start', async ({ page }) => {
			await page.goto('/car');
			const button = climate(page).getByRole('button', { name: 'Hold to heat to 21°' });
			await expect(climate(page)).toContainText('Off');
			await button.click();
			// Longer than the hold, so a start would have gone.
			await page.waitForTimeout(1500);
			await expect(button).toBeVisible();
			expect(sent()).toEqual([]);

			const box = (await button.boundingBox())!;
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.down();
			await page.waitForTimeout(1200);
			await page.mouse.up();
			await expect(climate(page)).toContainText('Asking the car…');
			await expect(climate(page).getByRole('button')).toHaveCount(0);
			await expect.poll(sent).toEqual([
				{
					command: 'air-conditioning/start',
					body: { targetTemperature: { value: 21, unit: 'CELSIUS' }, airConditioningWithoutExternalPower: true }
				}
			]);
			// The page asks the Hub again, and it hasn't sent anything more.
			await page.reload();
			await expect(climate(page)).toContainText('Asking the car…');
			expect(sent()).toHaveLength(1);
		});
	});

	test.describe('with sample data', () => {
		test('it plays out, and nothing is sent', async ({ page }) => {
			const asked: string[] = [];
			page.on('request', (request) => {
				if (request.url().includes('/api/car/climate')) asked.push(request.url());
			});
			await page.goto('/car');
			const button = climate(page).getByRole('button', { name: 'Hold to heat to 21°' });
			const box = (await button.boundingBox())!;
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.down();
			await page.waitForTimeout(1200);
			await page.mouse.up();
			await expect(climate(page)).toContainText('Asking the car…');
			await expect(climate(page)).toContainText('Heating to 21°');
			await expect(climate(page)).toContainText('Ready about 08:30');
			await climate(page).getByRole('button', { name: 'Stop' }).click();
			await expect(climate(page)).toContainText('Asking the car…');
			await expect(climate(page).getByRole('button', { name: 'Hold to heat to 21°' })).toBeVisible();
			expect(asked).toEqual([]);
		});

		test('there’s no button under 20% off the battery', async ({ page }) => {
			await page.goto('/car?car=low');
			await expect(climate(page)).toContainText('Battery under 20%, so plug it in to heat');
			await expect(climate(page).getByRole('button')).toHaveCount(0);
		});

		// Board D of design/mockups/energy/car-page.html.
		for (const state of ['off', 'asking', 'heating', 'low', 'failed'])
			for (const theme of ['day', 'evening'])
				test(`the Climate tile, ${state}, in the ${theme} theme`, async ({ page }) => {
					await page.goto(`/car?car=${state === 'off' ? 'none' : state}&theme=${theme}`);
					await page.evaluate(() => document.fonts.ready);
					const tile = climate(page);
					// Nothing cut off.
					for (const part of await tile.locator('.value, .line, button').all())
						expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth + 0.5)).toBe(true);
					expect(await tile.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
					await expect(tile).toHaveScreenshot(`car-climate-${state}${theme === 'day' ? '' : '-evening'}.png`);
				});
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

// Where the car is (AB#222).
test.describe('the map', () => {
	const place = (page: Page) => page.locator('.place');

	test.describe('with a pretend Škoda and map server', () => {
		test.use({ baseURL: PRETEND_CAR_URL });

		test('it shows the images from the Hub, with the street and town and no house number or postcode', async ({
			page
		}) => {
			const elsewhere: string[] = [];
			page.on('request', (request) => {
				const { origin, protocol } = new URL(request.url());
				if (protocol.startsWith('http') && origin !== PRETEND_CAR_URL) elsewhere.push(origin);
			});
			await page.goto('/car');
			await expect(place(page).locator('.where')).toHaveText('Parked · Orchard Way, Sampleton');
			await expect(place(page)).toContainText('© OpenStreetMap');
			const images = place(page).locator('img');
			await expect.poll(() => images.count()).toBeGreaterThan(5);
			for (const image of await images.all())
				await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
			const src = (await images.first().getAttribute('src'))!;
			const response = await page.request.get(src);
			expect(response.headers()['cache-control']).toBe('private, no-store');
			const html = await (await page.request.get('/car')).text();
			for (const secret of ['987Q', 'ZZ1', '50.3']) expect(html).not.toContain(secret);
			expect(elsewhere).toEqual([]);
		});

		test('a map that takes 5 seconds appears without leaving the page', async ({ page }) => {
			// The Hub's own answer while it's still fetching the images.
			let since: number | null = null;
			await page.route('**/api/car/map?*', async (route) => {
				since ??= Date.now();
				if (Date.now() - since < 5000) await route.fulfill({ json: { state: 'waiting' } });
				else await route.continue();
			});
			await page.goto('/car');
			await page.waitForTimeout(3000);
			await expect(place(page).locator('.pin')).toBeVisible();
			await expect(place(page).locator('img')).toHaveCount(0);
			const first = place(page).locator('img').first();
			await expect(first).toBeVisible({ timeout: 10_000 });
			await expect.poll(() => first.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
		});

		test('nothing about where it is goes to the other pages', async ({ page }) => {
			for (const path of ['/', '/energy'])
				for (const secret of ['Orchard', 'Sampleton', '/api/car/map'])
					expect(await (await page.request.get(path)).text()).not.toContain(secret);
		});
	});

	test.describe('with a map server that refuses', () => {
		test.use({ baseURL: PRETEND_CAR_CLIMATE_URL });

		test('a plain pin shows in its place, with the words', async ({ page }) => {
			await page.goto('/car');
			await expect(place(page).locator('.art')).toBeVisible();
			await expect(place(page).locator('img')).toHaveCount(0);
			await expect(place(page)).not.toContainText('OpenStreetMap');
			await expect(place(page).locator('.where')).toHaveText('Parked · Orchard Way, Sampleton');
		});
	});

	test.describe('with a map server that never answers', () => {
		test.use({ baseURL: PRETEND_CAR_NO_MAP_URL });

		// AB#225. One test, as the Hub waits 15 minutes after a failure, and its clock never moves.
		test('another tab opens at once, and a plain pin shows in the end, with the words', async ({ page }) => {
			// Not waiting for its images, which is when the page would have been held up.
			await page.goto('/car', { waitUntil: 'domcontentloaded' });
			await expect(place(page).locator('.map')).toBeVisible();
			await page.waitForTimeout(2000);
			const tapped = Date.now();
			await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Energy' }).click();
			await expect(page).toHaveURL('/energy', { timeout: 15_000 });
			const took = Date.now() - tapped;
			expect(took).toBeLessThan(1000);

			await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Car' }).click();
			await expect(place(page).locator('.map')).toBeVisible();
			await expect(place(page).locator('.art')).toBeVisible({ timeout: 15_000 });
			await expect(place(page).locator('.where')).toHaveText('Parked · Orchard Way, Sampleton');
		});
	});

	test('sample data shows the drawn map, and fetches nothing', async ({ page }) => {
		const asked: string[] = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (url.pathname.startsWith('/api/car') || (url.protocol.startsWith('http') && url.hostname !== 'localhost'))
				asked.push(request.url());
		});
		await page.goto('/car');
		await expect(place(page).locator('.drawn')).toBeVisible();
		await expect(place(page).locator('.where')).toHaveText('Parked · Orchard Way, Sampleton');
		await page.waitForLoadState('networkidle');
		expect(asked).toEqual([]);
		expect((await page.request.get('/api/car/map/0?key=')).status()).toBe(404);
	});

	// Boards B and B2 of design/mockups/energy/car-page.html.
	for (const theme of ['day', 'evening']) {
		for (const state of ['parked', 'home', 'moving', 'moving-home', 'last-seen', 'no-map', 'unknown'])
			test(`where it is, ${state}, in the ${theme} theme`, async ({ page }) => {
				await page.goto(`/car?car=${state}&theme=${theme}`);
				await page.evaluate(() => document.fonts.ready);
				// Only an address too long for its line is cut short, with "…".
				const cut = await place(page)
					.locator('.where')
					.evaluate((el) => el.scrollWidth > el.clientWidth);
				expect(cut).toBe(state === 'last-seen');
				await expect(place(page)).toHaveScreenshot(`car-place-${state}${theme === 'day' ? '' : '-evening'}.png`);
			});

		for (const state of ['shut', 'open', 'part-known', 'unknown'])
			test(`the lock card, ${state}, in the ${theme} theme`, async ({ page }) => {
				await page.goto(`/car?car=${state}&theme=${theme}`);
				await page.evaluate(() => document.fonts.ready);
				const card = page.locator('main .status');
				// Nothing cut off, and nothing over the time at the foot.
				expect(await card.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
				const chips = await card.locator('.chips').all();
				const foot = await card.locator('.foot').all();
				if (chips[0] && foot[0]) {
					const [above, below] = [(await chips[0].boundingBox())!, (await foot[0].boundingBox())!];
					expect(above.y + above.height).toBeLessThanOrEqual(below.y);
				}
				await expect(card).toHaveScreenshot(`car-lock-${state}${theme === 'day' ? '' : '-evening'}.png`);
			});
	}
});
