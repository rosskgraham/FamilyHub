// Adding photos in the family app (AB#144), against a pretend backend and Blob storage (backend.ts), with made-up
// sample images only (samples.ts).
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { exifOf } from '../src/lib/photo-files.ts';
import { Backend, TOO_MANY } from './backend.ts';
import { cameraJpeg, gif, heic, plain, type Sample } from './samples.ts';

let backend: Backend;

async function open(page: Page) {
	await backend.serve(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Photos', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Photos', level: 1 })).toBeVisible();
}

/** Picks photos with Add photos, as Android's photo picker would hand them over. */
async function pick(page: Page, ...samples: Sample[]) {
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: /^Add (more )?photos$/ }).click();
	const picker = await chooser;
	expect(picker.isMultiple()).toBe(true);
	await picker.setFiles(samples);
}

const rows = (page: Page) => page.getByRole('list', { name: 'Photos' }).getByRole('listitem');
const blob = (photoId: string) => backend.blobs.get(`/photos/${photoId}.jpg`)!;

test.beforeEach(() => {
	backend = new Backend();
});

test('Photos is a third tab, and Add photos opens a picker for images, several at once', async ({ page }) => {
	await open(page);

	await expect(page.getByText('Add photos here, or share them to FamilyHub from your photo app.')).toBeVisible();
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: 'Add photos' }).click();
	const picker = await chooser;
	expect(picker.isMultiple()).toBe(true);
	await expect(page.locator('input[type=file]')).toHaveAttribute('accept', 'image/*');
});

test('a camera photo is sent as an upright 1920 px JPEG with no EXIF, so no GPS, dated by its EXIF date', async ({
	page
}) => {
	const camera = await cameraJpeg();
	// The sample really has what must not be sent.
	expect(exifOf(camera.buffer)).toEqual({ takenAt: '2026-11-28T14:12:05', gps: true, orientation: 6 });
	await open(page);

	await pick(page, camera);

	await expect(page.getByText('Added 1 photo')).toBeVisible();
	await expect(rows(page)).toHaveText([/Sat 28 Nov, 14:12\s*Added/]);
	const [request] = backend.uploadRequests;
	expect(request!.taken_at).toBe('2026-11-28T14:12:05');
	// The duplicate check is on the original, not the copy.
	const { createHash } = await import('node:crypto');
	expect(request!.sha256).toBe(createHash('sha256').update(camera.buffer).digest('hex'));

	const sent = blob(request!.photo_id);
	expect(request!.size).toBe(sent.length);
	const metadata = await sharp(sent).metadata();
	expect(metadata.format).toBe('jpeg');
	expect([metadata.width, metadata.height]).toEqual([1440, 1920]);
	expect(backend.photoAdds[0]).toMatchObject({ width: 1440, height: 1920 });
	// No EXIF block at all: no date, no camera, no orientation, no GPS.
	expect(metadata.exif).toBeUndefined();
	expect(metadata.orientation).toBeUndefined();
	expect(exifOf(sent)).toEqual({ takenAt: null, gps: false, orientation: null });
	expect(sent.includes(Buffer.from('Exif\0\0'))).toBe(false);
	expect(sent.includes(Buffer.from('Sample Camera'))).toBe(false);
	// Upright: red at the top, blue at the bottom.
	const { data, info } = await sharp(sent).raw().toBuffer({ resolveWithObject: true });
	const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
	const [topRed, , topBlue] = pixel(720, 100);
	const [bottomRed, , bottomBlue] = pixel(720, 1820);
	expect(topRed).toBeGreaterThan(180);
	expect(topBlue).toBeLessThan(80);
	expect(bottomBlue).toBeGreaterThan(180);
	expect(bottomRed).toBeLessThan(80);
});

test('a PNG and a WebP are sent as JPEG copies', async ({ page }) => {
	await open(page);

	await pick(page, await plain('png', '#88c9bf', 'beach.png'), await plain('webp', '#f59e62', 'sunset.webp'));

	await expect(page.getByText('Added 2 photos')).toBeVisible();
	await expect(page.getByText('All 2 added')).toBeVisible();
	expect(backend.photoAdds).toHaveLength(2);
	for (const { photo_id } of backend.photoAdds) {
		const metadata = await sharp(blob(photo_id)).metadata();
		expect(metadata.format).toBe('jpeg');
		expect([metadata.width, metadata.height]).toEqual([800, 600]);
	}
});

test('the same photo again is already on the Hub, and uploads nothing; a deleted one comes back', async ({ page }) => {
	const photo = await plain('jpeg', '#7fb3e8', 'sky.jpg');
	await open(page);
	await pick(page, photo);
	await expect(page.getByText('Added 1 photo')).toBeVisible();

	await pick(page, photo);

	await expect(rows(page)).toHaveText([/Already on the Hub/]);
	await expect(page.getByText('1 was already on the Hub.')).toBeVisible();
	expect(backend.puts).toHaveLength(1);
	expect(backend.photoAdds).toHaveLength(1);

	// Deleted at the wall.
	[...backend.photos.values()][0]!.deleted = true;
	await pick(page, photo);

	await expect(rows(page)).toHaveText([/Back on the Hub: it had been deleted/]);
	await expect(page.getByText('1 had been deleted, and is back.')).toBeVisible();
	expect(backend.puts).toHaveLength(1);
});

test('photos added with no signal are kept, and sent when the signal is back, each once', async ({ page }) => {
	await open(page);
	backend.down = true;

	await pick(page, await plain('jpeg', '#5b6f95', 'one.jpg'), await plain('jpeg', '#ffb4a2', 'two.jpg'));

	await expect(page.getByText("2 photos will send when you're back online.")).toBeVisible();
	await expect(page.getByText('2 photos waiting')).toBeVisible();
	await expect(rows(page).getByText('◷ waiting')).toHaveCount(2);
	// Closing the app keeps them: they're in the phone's queue, already made smaller.
	await page.reload();
	await page.getByRole('button', { name: 'Photos', exact: true }).click();
	await expect(page.getByText('2 photos waiting')).toBeVisible();

	backend.down = false;
	await page.evaluate(() => dispatchEvent(new Event('online')));

	await expect(page.getByText('Added 2 photos')).toBeVisible();
	expect(backend.photoAdds).toHaveLength(2);
	expect(new Set(backend.photoAdds.map((op) => op.photo_id)).size).toBe(2);
	expect(backend.blobs.size).toBe(2);
	expect(backend.puts.length).toBe(2);
});

test('a HEIC, a GIF or anything else is not sent, and the page says why; for HEIC, how to switch it off', async ({
	page
}) => {
	await open(page);

	await pick(page, await plain('jpeg', '#3f8f5a', 'field.jpg'), heic(), gif());

	await expect(page.getByText('Added 1 of 3')).toBeVisible();
	await expect(page.getByText("1 couldn't be added: it's a HEIC photo")).toBeVisible();
	await expect(page.getByText('Advanced picture options, then Picture formats')).toBeVisible();
	await expect(page.getByText('Turn off High efficiency pictures')).toBeVisible();
	await expect(page.getByText('Only JPEG, PNG and WebP photos can be added.')).toBeVisible();
	await expect(rows(page)).toHaveText([/Added/, /Can't be added: HEIC/, /Can't be added: GIF/]);
	expect(backend.uploadRequests).toHaveLength(1);
	expect(backend.puts).toHaveLength(1);
});

test('when the Hub is full, the page says so in the backend’s words, and the photos leave the queue', async ({
	page
}) => {
	backend.full = true;
	await open(page);

	await pick(page, await plain('jpeg', '#88c9bf', 'a.jpg'), await plain('jpeg', '#24305e', 'b.jpg'));

	await expect(page.getByText('Added 0 of 2')).toBeVisible();
	await expect(page.getByText('The Hub is full', { exact: true })).toBeVisible();
	await expect(page.getByText(TOO_MANY)).toBeVisible();
	await expect(rows(page)).toHaveText([/Not added: the Hub is full/, /Not added: the Hub is full/]);

	// Nothing is left to try again: opened again, the page is empty, and nothing more is asked.
	const asked = backend.uploadRequests.length;
	await page.reload();
	await page.getByRole('button', { name: 'Photos', exact: true }).click();
	await expect(page.getByText('Add photos here, or share them to FamilyHub from your photo app.')).toBeVisible();
	expect(backend.uploadRequests.length).toBe(asked);
});
