import { expect, test, type Page } from '@playwright/test';
import { HEATING_URL, NOW } from '../playwright.config.ts';

// The Photos tab and slideshow (AB#146), with the sample Household's drawn photos: never real ones. The sample photos
// are taken two days apart going back from HUB_NOW, so each has its own date, which names it. Deleting is only tried
// on the third test Hub, so the screenshots here always see all eighteen.

const grid = (page: Page) => page.getByRole('region', { name: 'Photos' }).getByRole('listitem');
const viewer = (page: Page) => page.getByRole('region', { name: 'Photo', exact: true });
const slideshow = (page: Page) => page.getByLabel('Slideshow', { exact: true });
const controls = (page: Page) => page.getByRole('group', { name: 'Slideshow controls' });
/** The photo the slideshow is showing, by its date, once any change has finished fading. */
async function showing(page: Page): Promise<string> {
	const photo = slideshow(page).locator('img.photo');
	await expect(photo).toHaveCount(1);
	return (await photo.getAttribute('alt'))!;
}

/** Every photo on the page has loaded, so a screenshot never catches one half drawn. */
async function loaded(page: Page) {
	await page.evaluate(() => document.fonts.ready);
	await expect
		.poll(() =>
			page.evaluate(() =>
				[...document.images].every((img) => img.complete && (img.loading === 'lazy' || img.naturalWidth > 0))
			)
		)
		.toBe(true);
	await page.evaluate(() =>
		Promise.all([...document.images].filter((img) => img.loading !== 'lazy').map((img) => img.decode()))
	);
}

test.describe('on the main test Hub', () => {
	test.beforeEach(async ({ page }) => {
		await page.clock.setFixedTime(new Date(NOW));
	});

	test('the bar shows Photos after Ideas; the tab shows the photos newest taken first, six across, scrolling', async ({
		page
	}) => {
		await page.goto('/ideas');
		const tabs = await page.getByRole('navigation', { name: 'Views' }).getByRole('link').allTextContents();
		expect(tabs.indexOf('Photos')).toBe(tabs.indexOf('Ideas') + 1);
		await page.getByRole('link', { name: 'Photos', exact: true }).click();
		await expect(page).toHaveURL(/\/photos$/);
		await expect(page.getByRole('link', { name: 'Photos', exact: true })).toHaveAttribute('aria-current', 'page');

		await expect(page.getByText('18 photos · newest first · add more from the FamilyHub app')).toBeVisible();
		await expect(grid(page)).toHaveCount(18);
		await expect(grid(page).first().getByRole('button')).toHaveAccessibleName('Photo from Tuesday 27 October');
		await expect(grid(page).nth(1).getByRole('button')).toHaveAccessibleName('Photo from Sunday 25 October');
		// Six across: the seventh starts the second row.
		const tops = await grid(page).evaluateAll((items) => items.map((i) => Math.round(i.getBoundingClientRect().top)));
		expect(new Set(tops.slice(0, 6)).size).toBe(1);
		expect(tops[6]).toBeGreaterThan(tops[0]!);
		// More than fit, so the grid scrolls.
		const list = page.getByRole('region', { name: 'Photos' }).getByRole('list');
		expect(await list.evaluate((l) => l.scrollHeight > l.clientHeight)).toBe(true);

		await loaded(page);
		await expect(page).toHaveScreenshot('photos.png');
	});

	test('the Photos tab in the Evening theme', async ({ page }) => {
		await page.goto('/photos?theme=evening');
		await loaded(page);
		await expect(page).toHaveScreenshot('photos-evening.png');
	});

	test('with no photos, the tab says how to add them', async ({ page }) => {
		await page.goto('/photos?photos=none');
		await expect(page.getByRole('heading', { name: 'No photos yet' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Slideshow' })).toHaveCount(0);
		await loaded(page);
		await expect(page).toHaveScreenshot('photos-none.png');
	});

	test('a tap opens a photo, with its date and who added it; Previous and Next go through them in order', async ({
		page
	}) => {
		await page.goto('/photos');
		await grid(page).nth(1).getByRole('button').click();
		await expect(viewer(page)).toContainText('Sunday 25 October');
		await expect(viewer(page)).toContainText('Added by Ross · 2 days ago');
		await loaded(page);
		await expect(page).toHaveScreenshot('photos-open.png');

		await viewer(page).getByRole('button', { name: 'Next ›' }).click();
		await expect(viewer(page)).toContainText('Friday 23 October');
		await viewer(page).getByRole('button', { name: '‹ Previous' }).click();
		await viewer(page).getByRole('button', { name: '‹ Previous' }).click();
		await expect(viewer(page)).toContainText('Tuesday 27 October');
		await expect(viewer(page).getByRole('button', { name: '‹ Previous' })).toBeDisabled();

		await viewer(page).getByRole('button', { name: 'Close' }).click();
		await expect(grid(page)).toHaveCount(18);
	});

	test('Full screen pins a photo until it is closed, by the X or by a tap on it (AB#166)', async ({ page }) => {
		await page.goto('/photos');
		const pinned = page.getByRole('dialog', { name: 'Pinned photo' });
		for (const close of ['Close photo', 'Tap to close']) {
			await grid(page).nth(1).getByRole('button').click();
			await viewer(page).getByRole('button', { name: 'Full screen' }).click();
			await expect(pinned.getByRole('img')).toHaveAttribute('alt', /Sunday 25 October/);
			await pinned.getByRole('button', { name: close }).click();
			await expect(pinned).toHaveCount(0);
			await expect(viewer(page)).toBeVisible();
			await viewer(page).getByRole('button', { name: 'Close', exact: true }).click();
		}
	});

	test('a tap pauses the slideshow and shows Close and Play; Close goes back to the tab', async ({ page }) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/photos');
		// Standing still at 08:15 but for the tests' steps, so the controls are still showing for the screenshot.
		await page.clock.pauseAt(new Date(Date.parse(NOW) + 30_000));
		await grid(page).nth(6).getByRole('button').click();
		await viewer(page).getByRole('button', { name: 'Slideshow from here' }).click();
		await expect(page).toHaveURL(/\/photos\/slideshow\?from=sample-07$/);
		expect(await showing(page)).toBe('Photo from Thursday 15 October');
		await expect(controls(page)).toHaveCount(0);

		await slideshow(page).click({ position: { x: 960, y: 400 } });
		await expect(controls(page).getByRole('button', { name: 'Close' })).toBeVisible();
		await expect(controls(page).getByRole('button', { name: 'Play' })).toBeVisible();
		await expect(controls(page)).toContainText('Thursday 15 October');
		await expect(controls(page)).toContainText('Added by Leo · 12 days ago · 1 of 18');
		await loaded(page);
		await expect(page).toHaveScreenshot('photos-slideshow-paused.png');

		// Paused: still the same photo after 10 seconds would have changed it.
		await page.clock.runFor(7_000);
		expect(await showing(page)).toBe('Photo from Thursday 15 October');

		await controls(page).getByRole('button', { name: 'Close' }).click();
		await expect(page).toHaveURL(/\/photos$/);
		await expect(grid(page)).toHaveCount(18);
	});

	test('the slideshow shows every photo once, shuffled, before any repeats, about every 10 seconds', async ({
		page
	}) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/photos');
		const newestFirst = (await grid(page)
			.getByRole('button')
			.evaluateAll((b) => b.map((e) => e.getAttribute('aria-label')))) as string[];
		// The clock stands still but for the tests' steps, so the time the tests take never adds a photo.
		await page.clock.pauseAt(new Date(Date.parse(NOW) + 60_000));
		await page.getByRole('button', { name: 'Slideshow' }).click();
		await expect(page).toHaveURL(/\/photos\/slideshow$/);

		const seen = [await showing(page)];
		await page.clock.runFor(9_000);
		expect(await showing(page)).toBe(seen[0]);
		await page.clock.runFor(1_000);
		await expect.poll(() => showing(page)).not.toBe(seen[0]);
		seen.push(await showing(page));
		for (let i = 2; i < 18; i++) {
			await page.clock.runFor(10_000);
			await expect.poll(() => showing(page)).not.toBe(seen.at(-1));
			seen.push(await showing(page));
		}
		expect(new Set(seen).size).toBe(18);
		// Shuffled: not the tab's order, newest first.
		expect(seen).not.toEqual(newestFirst);
	});
});

test.describe('nothing shows photos without a tap', () => {
	test('a slideshow is still playing after two minutes untouched, and ends when Sleep starts', async ({ page }) => {
		// 21:50 in the UK, ten minutes before the sample Hub's Sleep hours start at 22:00.
		await page.clock.install({ time: new Date('2026-10-28T21:50:00Z') });
		await page.goto('/photos', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Slideshow' }).click();
		await expect(page).toHaveURL(/\/photos\/slideshow$/);

		await page.clock.fastForward('03:00');
		await expect(page).toHaveURL(/\/photos\/slideshow$/);
		await expect(slideshow(page)).toBeVisible();

		await page.clock.fastForward('07:30');
		await expect(page.getByRole('button', { name: 'Wake the Hub' })).toBeVisible();
		await expect(page).toHaveURL(/\/$/);
		await expect(slideshow(page)).toHaveCount(0);
		await expect(page.locator('img[src^="/sample-photos/"]')).toHaveCount(0);
	});

	test('the Photos tab goes back to Today after two minutes, and Today has no photos', async ({ page }) => {
		await page.clock.install({ time: new Date(NOW) });
		await page.goto('/photos', { waitUntil: 'networkidle' });
		await page.clock.fastForward('02:05');
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByText('Coming up')).toBeVisible();
		await expect(page.locator('img[src^="/sample-photos/"], img[src^="/api/photos/"]')).toHaveCount(0);
		await expect(slideshow(page)).toHaveCount(0);
	});
});

test.describe('deleting, on the third test Hub', () => {
	test.use({ baseURL: HEATING_URL });

	test('Delete hides the photo at once and offers Undo; Undo brings it back', async ({ page, request }) => {
		await page.clock.setFixedTime(new Date(NOW));
		await page.goto('/photos');
		await expect(grid(page)).toHaveCount(18);
		const photo = page.getByRole('button', { name: 'Photo from Friday 23 October' });
		await photo.click();
		await viewer(page).getByRole('button', { name: 'Delete' }).click();

		await expect(viewer(page)).toHaveCount(0);
		await expect(photo).toHaveCount(0);
		await expect(grid(page)).toHaveCount(17);
		await expect(page.getByRole('status').filter({ hasText: 'Photo deleted' })).toBeVisible();
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(photo).toBeVisible();
		await expect(grid(page)).toHaveCount(18);
		await expect(page.getByRole('status').filter({ hasText: 'Photo deleted' })).toHaveCount(0);

		// Deleted at the Hub, not only on the screen: still gone when the page loads again.
		await photo.click();
		await viewer(page).getByRole('button', { name: 'Delete' }).click();
		await expect(grid(page)).toHaveCount(17);
		await page.reload();
		await expect(grid(page)).toHaveCount(17);
		await expect(photo).toHaveCount(0);
		const restored = await request.post('/api/photos', { data: { action: 'restore', id: 'sample-03' } });
		expect(restored.status()).toBe(200);
	});
});
