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

	expectCleanUpright(blob(request!.photo_id), request!.size);
	expect(backend.photoAdds[0]).toMatchObject({ width: 1440, height: 1920 });
});

/** A copy sent as it must be: a 1440×1920 JPEG, upright (red at the top, blue at the bottom), with no EXIF. */
async function expectCleanUpright(sent: Buffer, size: number) {
	expect(size).toBe(sent.length);
	const metadata = await sharp(sent).metadata();
	expect(metadata.format).toBe('jpeg');
	expect([metadata.width, metadata.height]).toEqual([1440, 1920]);
	// No EXIF block at all: no date, no camera, no orientation, no GPS.
	expect(metadata.exif).toBeUndefined();
	expect(metadata.orientation).toBeUndefined();
	expect(exifOf(sent)).toEqual({ takenAt: null, gps: false, orientation: null });
	expect(sent.includes(Buffer.from('Exif\0\0'))).toBe(false);
	expect(sent.includes(Buffer.from('Sample Camera'))).toBe(false);
	const { data, info } = await sharp(sent).raw().toBuffer({ resolveWithObject: true });
	const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
	const [topRed, , topBlue] = pixel(720, 100);
	const [bottomRed, , bottomBlue] = pixel(720, 1820);
	expect(topRed).toBeGreaterThan(180);
	expect(topBlue).toBeLessThan(80);
	expect(bottomBlue).toBeGreaterThan(180);
	expect(bottomRed).toBeLessThan(80);
}

// A phone's biggest camera photos (AB#144, seen on a 50 MP Samsung): decoding them whole can fail on a phone, so
// they're decoded straight to the copy's size.
test('a 50 MP camera photo and a normal one are both sent as upright 1920 px JPEGs with no EXIF', async ({ page }) => {
	const big = await cameraJpeg('big.jpg', 8160, 6120);
	const normal = await cameraJpeg('normal.jpg');
	await open(page);

	await pick(page, big, normal);

	await expect(page.getByText('Added 2 photos')).toBeVisible();
	for (const request of backend.uploadRequests) await expectCleanUpright(blob(request.photo_id), request.size);
});

// Desktop Chromium decodes a 50 MP photo whole, so this stands in for a phone that won't: decoding at full size
// fails, as Ross's Samsung did.
test('a 50 MP photo is decoded straight to the smaller size, never whole', async ({ page }) => {
	await page.addInitScript(() => {
		const decode = window.createImageBitmap.bind(window);
		window.createImageBitmap = ((source: ImageBitmapSource, options?: ImageBitmapOptions) =>
			options?.resizeWidth
				? decode(source, options)
				: Promise.reject(new DOMException('Out of memory', 'InvalidStateError'))) as typeof createImageBitmap;
	});
	await open(page);

	await pick(page, await cameraJpeg('big.jpg', 8160, 6120), await plain('png', '#88c9bf', 'beach.png'));

	await expect(page.getByText('Added 2 photos')).toBeVisible();
	const [request] = backend.uploadRequests;
	await expectCleanUpright(blob(request!.photo_id), request!.size);
});

test('if decoding at the smaller size fails, another way still sends an upright copy with no EXIF', async ({
	page
}) => {
	await page.addInitScript(() => {
		const decode = window.createImageBitmap.bind(window);
		window.createImageBitmap = ((source: ImageBitmapSource, options?: ImageBitmapOptions) =>
			options?.resizeWidth
				? Promise.reject(new DOMException('Too big for this phone', 'InvalidStateError'))
				: decode(source, options)) as typeof createImageBitmap;
	});
	await open(page);

	await pick(page, await cameraJpeg('big.jpg', 8160, 6120));

	await expect(page.getByText('Added 1 photo')).toBeVisible();
	const [request] = backend.uploadRequests;
	await expectCleanUpright(blob(request!.photo_id), request!.size);
});

// Ross's phone failed an ordinary 11 MP photo with InvalidStateError on one try and added it on the next.
test('a decode that fails once is tried again, and the photo is added', async ({ page }) => {
	await page.addInitScript(() => {
		const decode = window.createImageBitmap.bind(window);
		const imageDecode = HTMLImageElement.prototype.decode;
		let bitmaps = 0;
		let images = 0;
		window.createImageBitmap = ((source: ImageBitmapSource, options?: ImageBitmapOptions) =>
			++bitmaps <= 2
				? Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError'))
				: decode(source, options)) as typeof createImageBitmap;
		HTMLImageElement.prototype.decode = function () {
			return ++images <= 1
				? Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError'))
				: imageDecode.call(this);
		};
	});
	const warned: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'warning') warned.push(message.text());
	});
	await open(page);

	await pick(page, await cameraJpeg('whatsapp.jpg', 4342, 2589));

	await expect(page.getByText('Added 1 photo')).toBeVisible();
	expect(warned.join(' ')).toContain('try 1');
});

test("a photo that can't be decoded at all says why, on the page and in the console", async ({ page }) => {
	await page.addInitScript(() => {
		window.createImageBitmap = (() =>
			Promise.reject(new DOMException('Not decodable', 'EncodingError'))) as typeof createImageBitmap;
		HTMLImageElement.prototype.decode = () => Promise.reject(new DOMException('Not decodable', 'EncodingError'));
	});
	const logged: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') logged.push(message.text());
	});
	await open(page);

	await pick(page, await plain('jpeg', '#3f8f5a', 'field.jpg'));

	await expect(rows(page)).toHaveText([/Not added\. It couldn't be read \(EncodingError, decode\)/]);
	expect(backend.uploadRequests).toHaveLength(0);
	expect(logged.join(' ')).toContain('EncodingError');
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

test('a photo whose blob was swept before its add is uploaded again from the queue, and ends as added', async ({
	page
}) => {
	backend.sweepBeforeNextAdd = true;
	await open(page);

	await pick(page, await plain('jpeg', '#3366cc', 'sample.jpg'));

	await expect(page.getByText('Added 1 photo')).toBeVisible();
	expect(backend.uploadRequests).toHaveLength(2);
	expect(backend.photoAdds).toHaveLength(2);
	expect(backend.photos.size).toBe(1);
	expect(backend.blobs.size).toBe(1);
});
