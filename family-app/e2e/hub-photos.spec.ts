// Seeing and deleting the Hub's photos in the family app (AB#147, mockup boards AA to AF), against the pretend
// backend and Blob storage (backend.ts), with made-up sample images only (samples.ts).
import { expect, test, type Page } from '@playwright/test';
import { Backend, MEMBER_ID } from './backend.ts';
import { scene, type Sample } from './samples.ts';

let backend: Backend;

const grid = (page: Page) => page.getByRole('list', { name: 'On the Hub' });
const tiles = (page: Page) => grid(page).getByRole('button');
const count = (page: Page) => page.locator('header .count');

/** Four photos on the Hub: one added by this phone's Member, taken on four days, added in another order. */
async function seed() {
	backend.addPhoto('p-28', (await scene(0, '2026:11:28 14:12:00')).buffer, '2026-11-28T14:12:00');
	backend.addPhoto('p-30', (await scene(1, '2026:11:30 09:31:00')).buffer, '2026-11-30T09:31:00', MEMBER_ID);
	backend.addPhoto('p-26', (await scene(2, '2026:11:26 10:05:00')).buffer, '2026-11-26T10:05:00');
	backend.addPhoto('p-29', (await scene(3, '2026:11:29 18:40:00')).buffer, '2026-11-29T18:40:00');
}

async function open(page: Page) {
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Photos', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Photos', level: 1 })).toBeVisible();
}

async function pick(page: Page, ...samples: Sample[]) {
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: /^Add (more )?photos$/ }).click();
	await (await chooser).setFiles(samples);
}

test.beforeEach(() => {
	backend = new Backend();
});

test('the Photos tab shows the Hub’s photos three across, newest taken first, from their read URLs', async ({
	page
}) => {
	await seed();
	await open(page);

	await expect(count(page)).toHaveText('4 on the Hub');
	await expect(tiles(page)).toHaveCount(4);
	expect(await tiles(page).evaluateAll((all) => all.map((tile) => tile.getAttribute('aria-label')))).toEqual(
		['Monday 30 November', 'Sunday 29 November', 'Saturday 28 November', 'Thursday 26 November'].map(
			(day) => `Photo from ${day}`
		)
	);
	// Three across: the first three side by side, the fourth on the next row.
	const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await tiles(page).nth(i).boundingBox())!));
	expect(new Set(boxes.slice(0, 3).map((box) => Math.round(box.y))).size).toBe(1);
	expect(boxes[3]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height - 1);
	expect(boxes[3]!.x).toBeCloseTo(boxes[0]!.x, 0);
	// Square, and each loaded with its read URL.
	expect(boxes[0]!.width).toBeCloseTo(boxes[0]!.height, 0);
	await expect(grid(page).locator('img')).toHaveCount(4);
	await expect(grid(page).locator('img').first()).toHaveAttribute(
		'src',
		/^https:\/\/blobs\.e2e\.test\/photos\/p-30\.jpg\?sig=read-/
	);
	await expect
		.poll(() =>
			grid(page)
				.locator('img')
				.first()
				.evaluate((img: HTMLImageElement) => img.naturalWidth)
		)
		.toBe(1200);
	await expect(page.getByText('Add photos here, or share them')).toHaveCount(0);
});

test('below photos being added, the Hub’s come under a divider, the new one with them', async ({ page }) => {
	await seed();
	// The backend tells every phone about the add, this one too.
	backend.live = true;
	await open(page);
	await expect.poll(() => backend.connected).toBe(1);

	await pick(page, await scene(4, '2026:12:01 08:02:00'));

	await expect(page.getByText('Added 1 photo')).toBeVisible();
	await expect(page.getByText('On the Hub · 4')).toBeVisible();
	backend.tell('photos', backend.photoSeq);
	await expect(page.getByText('On the Hub · 5')).toBeVisible();
	await expect(tiles(page)).toHaveCount(5);
	// The rows of what was added come first.
	const row = (await page.getByRole('list', { name: 'Photos' }).boundingBox())!;
	expect((await grid(page).boundingBox())!.y).toBeGreaterThan(row.y);
});

test('tiles below the fold aren’t loaded until they’re scrolled to', async ({ page }) => {
	const jpeg = (await scene(0, '2026:11:01 12:00:00')).buffer;
	for (let day = 1; day <= 30; day++) {
		backend.addPhoto(`p-${day}`, jpeg, `2026-11-${String(day).padStart(2, '0')}T12:00:00`);
	}
	await open(page);
	await expect(count(page)).toHaveText('30 on the Hub');
	await expect.poll(() => backend.reads.length).toBeGreaterThan(0);
	// Give anything that would load a moment to ask.
	await page.waitForTimeout(500);

	// Newest first, so the oldest, p-1, is the last tile, well below the fold.
	expect(backend.reads.length).toBeLessThan(20);
	expect(backend.reads).not.toContain('p-1');

	await tiles(page).last().scrollIntoViewIfNeeded();

	await expect.poll(() => backend.reads).toContain('p-1');
});

test('a tap opens the photo with when it was taken and added; ‹ ›, swipe, Close and Back', async ({ page }) => {
	await seed();
	await open(page);

	await tiles(page).nth(0).click();
	const viewer = page.getByRole('region', { name: 'Photo' });
	await expect(viewer).toContainText('1 of 4');
	await expect(viewer).toContainText('Monday 30 November');
	await expect(viewer).toContainText('Added by you · today');
	await expect(viewer.getByRole('img')).toHaveAttribute('src', /p-30\.jpg/);

	await viewer.getByRole('button', { name: 'The one after' }).click();
	await expect(viewer).toContainText('2 of 4');
	await expect(viewer).toContainText('Sunday 29 November');
	// Someone else's: no name.
	await expect(viewer).toContainText('Added today');
	await expect(viewer).not.toContainText('by');

	// A swipe to the left: the one after.
	const stage = (await viewer.getByRole('img').boundingBox())!;
	const y = stage.y + stage.height / 2;
	await page.mouse.move(stage.x + stage.width * 0.8, y);
	await page.mouse.down();
	await page.mouse.move(stage.x + stage.width * 0.2, y, { steps: 5 });
	await page.mouse.up();
	await expect(viewer).toContainText('3 of 4');

	await viewer.getByRole('button', { name: 'The one before' }).click();
	await expect(viewer).toContainText('2 of 4');

	await viewer.getByRole('button', { name: 'Close', exact: true }).first().click();
	await expect(viewer).toHaveCount(0);
	await expect(count(page)).toHaveText('4 on the Hub');

	// Back closes it too, and stays in the app.
	await tiles(page).nth(3).click();
	await expect(viewer).toContainText('4 of 4');
	await page.goBack();
	await expect(viewer).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Photos', level: 1 })).toBeVisible();
});

test('Delete takes the photo off at once and sends delete; Undo within 8 seconds sends restore', async ({ page }) => {
	await seed();
	await open(page);

	await tiles(page).nth(1).click();
	await page.getByRole('button', { name: 'Delete' }).click();

	await expect(page.getByRole('region', { name: 'Photo' })).toHaveCount(0);
	await expect(tiles(page)).toHaveCount(3);
	await expect(page.getByLabel('Photo from Sunday 29 November')).toHaveCount(0);
	await expect(count(page)).toHaveText('3 on the Hub');
	await expect(page.getByRole('status').filter({ hasText: 'Photo deleted, from the wall too' })).toBeVisible();
	await expect.poll(() => backend.photoChanges.map((op) => [op.type, op.photo_id])).toEqual([['delete', 'p-29']]);
	expect(backend.hubPhotos.get('p-29')!.deleted).toBe(true);

	await page.getByRole('button', { name: 'Undo' }).click();

	await expect(tiles(page)).toHaveCount(4);
	await expect(page.getByLabel('Photo from Sunday 29 November')).toBeVisible();
	await expect
		.poll(() => backend.photoChanges.map((op) => [op.type, op.photo_id]))
		.toEqual([
			['delete', 'p-29'],
			['restore', 'p-29']
		]);
	expect(backend.hubPhotos.get('p-29')!.deleted).toBe(false);
	await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('Undo goes after 8 seconds, and the delete stays', async ({ page }) => {
	await seed();
	await page.clock.install();
	await open(page);

	await tiles(page).nth(0).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
	await page.clock.runFor(8_000);

	await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
	await expect(tiles(page)).toHaveCount(3);
	expect(backend.photoChanges.map((op) => op.type)).toEqual(['delete']);
});

test('with no signal, a delete hides the photo, the banner says it will send, and it’s sent once', async ({ page }) => {
	await seed();
	await open(page);
	await expect(tiles(page)).toHaveCount(4);
	backend.down = true;

	await tiles(page).nth(0).click();
	await page.getByRole('button', { name: 'Delete' }).click();

	await expect(page.getByText("1 delete will send when you're back online.")).toBeVisible();
	await expect(tiles(page)).toHaveCount(3);
	await expect(page.getByRole('status').filter({ hasText: /^Photo deleted\s*Undo$/ })).toBeVisible();
	// Photos already loaded stay.
	await expect(grid(page).locator('img')).toHaveCount(3);
	expect(backend.photoChanges).toEqual([]);

	backend.down = false;
	await page.evaluate(() => dispatchEvent(new Event('online')));

	await expect(page.getByText('No signal')).toHaveCount(0);
	await expect.poll(() => backend.photoChanges.map((op) => [op.type, op.photo_id])).toEqual([['delete', 'p-30']]);
	await expect(tiles(page)).toHaveCount(3);
	await page.waitForTimeout(500);
	expect(backend.photoChanges).toHaveLength(1);
});

test('with no signal, Undo before the delete was sent sends nothing', async ({ page }) => {
	await seed();
	await open(page);
	await expect(tiles(page)).toHaveCount(4);
	backend.down = true;
	await tiles(page).nth(0).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByText("1 delete will send when you're back online.")).toBeVisible();

	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(tiles(page)).toHaveCount(4);
	backend.down = false;
	await page.evaluate(() => dispatchEvent(new Event('online')));

	await expect(page.getByText('No signal')).toHaveCount(0);
	await page.waitForTimeout(500);
	expect(backend.photoChanges).toEqual([]);
	expect(backend.hubPhotos.get('p-30')!.deleted).toBe(false);
});

test('a photo added or deleted at the wall or on another phone appears or goes without a reload', async ({ page }) => {
	await seed();
	backend.live = true;
	await open(page);
	await expect(tiles(page)).toHaveCount(4);
	// Connected, and caught up as it connected, so what follows comes only with the live update.
	await expect.poll(() => backend.connected).toBe(1);
	await page.waitForTimeout(300);

	backend.addPhoto('p-01', (await scene(4, '2026:12:01 08:00:00')).buffer, '2026-12-01T08:00:00');
	backend.changePhoto({ id: crypto.randomUUID(), type: 'delete', photo_id: 'p-28' });
	backend.tell('photos', backend.photoSeq);

	await expect(page.getByLabel('Photo from Tuesday 1 December')).toBeVisible();
	await expect(page.getByLabel('Photo from Saturday 28 November')).toHaveCount(0);
	await expect(tiles(page).first()).toHaveAttribute('aria-label', 'Photo from Tuesday 1 December');
});

test('with no photos on the Hub and none being added, the page says what it’s for', async ({ page }) => {
	await open(page);

	await expect(count(page)).toHaveText('None on the Hub yet');
	await expect(page.getByText('Add photos here, or share them to FamilyHub from your photo app.')).toBeVisible();
	await expect(grid(page)).toHaveCount(0);
});
