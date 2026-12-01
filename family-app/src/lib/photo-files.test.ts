import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
	exifOf,
	firstOf,
	fileDate,
	kindOf,
	MOST_A_SHARE,
	sha256Hex,
	takenTitle,
	typeLabel
} from './photo-files.ts';

// Made-up sample images only, drawn here: never a real photo.
async function sampleJpeg(exif = true): Promise<Uint8Array> {
	let image = sharp({ create: { width: 40, height: 30, channels: 3, background: '#3f8f5a' } });
	if (exif) {
		image = image.withMetadata({ orientation: 6 }).withExifMerge({
			IFD2: { DateTimeOriginal: '2026:11:28 14:12:05' },
			IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' }
		});
	}
	return new Uint8Array(await image.jpeg().toBuffer());
}

const bytes = (...values: (number | string)[]) =>
	new Uint8Array(values.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])));

describe('the kind of a file, by its first bytes', () => {
	it('knows JPEG, PNG and WebP', async () => {
		expect(kindOf(await sampleJpeg(false))).toBe('jpeg');
		expect(kindOf(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0))).toBe('png');
		expect(kindOf(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('webp');
	});

	it('knows HEIC, whatever it is called', () => {
		expect(kindOf(bytes(0, 0, 0, 24, 'ftypheic', 0, 0, 0, 0))).toBe('heic');
		expect(kindOf(bytes(0, 0, 0, 24, 'ftypmif1', 0, 0, 0, 0))).toBe('heic');
		expect(kindOf(bytes(0, 0, 0, 24, 'ftyphevc', 0, 0, 0, 0))).toBe('heic');
	});

	it('calls anything else other: a GIF, a video, an AVIF, text', () => {
		expect(kindOf(bytes('GIF89a', 0, 0, 0, 0))).toBe('other');
		expect(kindOf(bytes(0, 0, 0, 24, 'ftypisom', 0, 0, 0, 0))).toBe('other');
		expect(kindOf(bytes(0, 0, 0, 24, 'ftypavif', 0, 0, 0, 0))).toBe('other');
		expect(kindOf(bytes('hello'))).toBe('other');
	});

	it('names a type that can’t be added from its MIME type or its extension', () => {
		expect(typeLabel({ type: 'image/gif', name: 'party.gif' })).toBe('GIF');
		expect(typeLabel({ type: '', name: 'clip.mov' })).toBe('MOV');
		expect(typeLabel({ type: 'video/mp4', name: 'clip' })).toBe('MP4');
		expect(typeLabel({ type: '', name: 'noextension' })).toBe('');
	});
});

describe('EXIF', () => {
	it('reads the date taken, and sees GPS and orientation, in a JPEG', async () => {
		expect(exifOf(await sampleJpeg())).toEqual({ takenAt: '2026-11-28T14:12:05', gps: true, orientation: 6 });
	});

	it('finds nothing in a JPEG with no EXIF, or in another type', async () => {
		const none = { takenAt: null, gps: false, orientation: null };
		expect(exifOf(await sampleJpeg(false))).toEqual(none);
		expect(exifOf(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toEqual(none);
	});

	it('survives a truncated or nonsense EXIF block', async () => {
		const jpeg = await sampleJpeg();
		expect(() => exifOf(jpeg.slice(0, 40))).not.toThrow();
		expect(exifOf(bytes(0xff, 0xd8, 0xff, 0xe1, 0, 10, 'Exif', 0, 0, 'MM'))).toEqual({
			takenAt: null,
			gps: false,
			orientation: null
		});
	});

	it('takes the file’s date, as the phone’s local time, when there is no EXIF date', () => {
		const local = new Date(2026, 10, 29, 10, 5, 9).getTime();
		expect(fileDate(local)).toBe('2026-11-29T10:05:09');
	});
});

describe('a share', () => {
	it(`adds the first ${MOST_A_SHARE} and says how many more weren’t`, () => {
		const files = Array.from({ length: 31 }, (_, i) => `photo-${i}`);
		const { first, rest } = firstOf(files);
		expect(first).toEqual(files.slice(0, 30));
		expect(rest).toBe(1);
		expect(firstOf(files.slice(0, 3))).toEqual({ first: files.slice(0, 3), rest: 0 });
	});
});

it('hashes the original with SHA-256, as lowercase hex', async () => {
	expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
		'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
	);
});

it('titles a row by when the photo was taken', () => {
	expect(takenTitle('2026-11-28T14:12:05')).toBe('Sat 28 Nov, 14:12');
	expect(takenTitle(null)).toBe('');
});
