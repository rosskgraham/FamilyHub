// A photo on its way from the phone to the Hub (AB#144, Feature #16): what kind of file it is, when it was taken,
// the SHA-256 of the original (the backend's duplicate check, #143), and the display copy that is sent instead of
// it: at most 1920 px on the long side, a JPEG drawn from a canvas, which carries no EXIF, so no GPS.
import { dayTitle } from './repeats.ts';

/** The most photos one share or pick adds (Ross, 1 December 2026). The rest are left, and the page says so. */
export const MOST_A_SHARE = 30;
/** The long side of the display copy, as Feature #16 decided. */
export const LONG_SIDE = 1920;
/** The backend's limit for a photo (backend/familyhub_api/photos.py, MOST_BYTES). */
export const MOST_BYTES = 3 * 1024 * 1024;
// JPEG quality, about 0.85, with lower ones tried only if a copy would be over the backend's limit.
const QUALITIES = [0.85, 0.7, 0.55];

/** JPEG, PNG and WebP can be added; HEIC gets how to switch it off; anything else can't be added. */
export type Kind = 'jpeg' | 'png' | 'webp' | 'heic' | 'other';

const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1', 'heif']);

function ascii(data: Uint8Array, from: number, length: number): string {
	return String.fromCharCode(...data.subarray(from, from + length));
}

/** The kind of a file, by its first bytes rather than its name, which a share may not give. */
export function kindOf(head: Uint8Array): Kind {
	if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
	if (head[0] === 0x89 && ascii(head, 1, 3) === 'PNG') return 'png';
	if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return 'webp';
	if (ascii(head, 4, 4) === 'ftyp' && HEIC_BRANDS.has(ascii(head, 8, 4))) return 'heic';
	return 'other';
}

/** "GIF", "MOV": a type that can't be added, from its MIME type, else its extension. Empty if neither says. */
export function typeLabel(file: { type: string; name: string }): string {
	const sub = file.type.split('/')[1];
	if (sub) return sub.toUpperCase();
	const dot = file.name.lastIndexOf('.');
	return dot > 0 ? file.name.slice(dot + 1).toUpperCase() : '';
}

/** What a photo's EXIF says that matters here. GPS and orientation are read only to prove they're gone. */
export interface Exif {
	/** DateTimeOriginal, else DateTime, as ISO 8601 with no time zone, as the camera wrote it. */
	takenAt: string | null;
	gps: boolean;
	orientation: number | null;
}

const NO_EXIF: Exif = { takenAt: null, gps: false, orientation: null };

/** The EXIF block of a JPEG (its APP1 segment). Anything that isn't a JPEG with EXIF has none. */
export function exifOf(data: Uint8Array): Exif {
	try {
		return readExif(data) ?? NO_EXIF;
	} catch {
		// A truncated or nonsense block: as if there were none.
		return NO_EXIF;
	}
}

function readExif(data: Uint8Array): Exif | null {
	if (kindOf(data) !== 'jpeg') return null;
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	let at = 2;
	while (at + 4 <= data.length && data[at] === 0xff) {
		const marker = data[at + 1]!;
		// Start of scan: the picture itself, after every segment that could hold EXIF.
		if (marker === 0xda) return null;
		const length = view.getUint16(at + 2);
		if (marker === 0xe1 && ascii(data, at + 4, 6) === 'Exif\0\0') return readTiff(view, at + 10);
		at += 2 + length;
	}
	return null;
}

function readTiff(view: DataView, tiff: number): Exif {
	const order = String.fromCharCode(view.getUint8(tiff), view.getUint8(tiff + 1));
	if (order !== 'II' && order !== 'MM') return NO_EXIF;
	const little = order === 'II';
	const u16 = (at: number) => view.getUint16(at, little);
	const u32 = (at: number) => view.getUint32(at, little);

	/** The entries of an IFD, by tag: each entry's type, count and the offset of its value or value pointer. */
	const entries = (offset: number) => {
		const found = new Map<number, { type: number; count: number; at: number }>();
		const start = tiff + offset;
		const count = u16(start);
		for (let i = 0; i < count; i++) {
			const entry = start + 2 + i * 12;
			found.set(u16(entry), { type: u16(entry + 2), count: u32(entry + 4), at: entry + 8 });
		}
		return found;
	};
	const text = (entry: { count: number; at: number } | undefined) => {
		if (!entry) return null;
		const at = entry.count > 4 ? tiff + u32(entry.at) : entry.at;
		let out = '';
		for (let i = 0; i < entry.count; i++) {
			const c = view.getUint8(at + i);
			if (c === 0) break;
			out += String.fromCharCode(c);
		}
		return out;
	};

	const ifd0 = entries(u32(tiff + 4));
	const exifPointer = ifd0.get(0x8769);
	const exifIfd = exifPointer ? entries(u32(exifPointer.at)) : new Map();
	const orientation = ifd0.get(0x0112);
	return {
		takenAt: isoDate(text(exifIfd.get(0x9003)) ?? text(ifd0.get(0x0132))),
		gps: ifd0.has(0x8825),
		orientation: orientation ? u16(orientation.at) : null
	};
}

/** "2026:11:28 14:12:05", EXIF's way, as "2026-11-28T14:12:05". */
function isoDate(exif: string | null): string | null {
	const match = exif?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
	if (!match || match[1] === '0000') return null;
	const [, y, mo, d, h, mi, s] = match;
	return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** A file's date, as the phone's local time with no time zone, like an EXIF date. */
export function fileDate(time: number): string {
	const at = new Date(time);
	const pad = (n: number) => String(n).padStart(2, '0');
	return (
		`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` +
		`T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
	);
}

/** "Sat 28 Nov, 14:12": a row's title, from when the photo was taken. */
export function takenTitle(takenAt: string | null): string {
	if (!takenAt) return '';
	return `${dayTitle(takenAt.slice(0, 10))}, ${takenAt.slice(11, 16)}`;
}

/** The first MOST_A_SHARE files, and how many more there were. */
export function firstOf<T>(files: T[]): { first: T[]; rest: number } {
	return { first: files.slice(0, MOST_A_SHARE), rest: Math.max(0, files.length - MOST_A_SHARE) };
}

/** The SHA-256 of the original, as the backend wants it: 64 lowercase hex characters. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Which step of preparing a photo failed. */
export type Step = 'read' | 'decode' | 'encode';

/** A step of preparing a photo failed. Its name is the cause's, such as InvalidStateError, to show and log. */
export class PhotoStepFailed extends Error {
	readonly step: Step;

	constructor(step: Step, cause: unknown) {
		super(cause instanceof Error ? cause.message : String(cause), { cause });
		this.step = step;
		this.name = cause instanceof Error ? cause.name : 'Error';
	}
}

/** An image's size as stored, and its EXIF orientation, read from its first bytes without decoding it. */
export interface StoredSize {
	width: number;
	height: number;
	orientation: number | null;
}

/** The size of a JPEG (its SOF marker), PNG (IHDR) or WebP (VP8, VP8L or VP8X), or null if it can't be read. */
export function imageSize(data: Uint8Array): StoredSize | null {
	try {
		const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
		const kind = kindOf(data);
		if (kind === 'jpeg') return jpegSize(data, view);
		if (kind === 'png') return { width: view.getUint32(16), height: view.getUint32(20), orientation: null };
		if (kind === 'webp') return webpSize(data, view);
	} catch {
		// Truncated: as if it couldn't be read.
	}
	return null;
}

// The start-of-frame markers, which hold a JPEG's size: every SOFn but DHT (C4), JPG (C8) and DAC (CC).
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(data: Uint8Array, view: DataView): StoredSize | null {
	let at = 2;
	while (at + 9 <= data.length) {
		if (data[at] !== 0xff) return null;
		const marker = data[at + 1]!;
		// Padding between segments.
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		if (marker === 0xda) return null;
		const length = view.getUint16(at + 2);
		if (SOF.has(marker)) {
			const size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
			return size.width && size.height ? { ...size, orientation: exifOf(data).orientation } : null;
		}
		at += 2 + length;
	}
	return null;
}

function webpSize(data: Uint8Array, view: DataView): StoredSize | null {
	const chunk = ascii(data, 12, 4);
	const u24 = (at: number) => data[at]! | (data[at + 1]! << 8) | (data[at + 2]! << 16);
	if (chunk === 'VP8X') return { width: u24(24) + 1, height: u24(27) + 1, orientation: null };
	if (chunk === 'VP8L') {
		const bits = view.getUint32(21, true);
		return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, orientation: null };
	}
	if (chunk === 'VP8 ') {
		return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, orientation: null };
	}
	return null;
}

/** The copy's size: the stored size turned as its EXIF orientation says (5 to 8 swap the sides), fitted to LONG_SIDE. */
export function copySize({ width, height, orientation }: StoredSize): { width: number; height: number } {
	const [w, h] = orientation && orientation >= 5 ? [height, width] : [width, height];
	const scale = Math.min(1, LONG_SIDE / Math.max(w, h));
	return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** The display copy of a photo: a JPEG of at most LONG_SIDE on the long side, upright, with no EXIF. */
export interface DisplayCopy {
	jpeg: Blob;
	width: number;
	height: number;
}

/** Something a canvas can draw, with its size. */
interface Decoded {
	source: CanvasImageSource;
	width: number;
	height: number;
	release: () => void;
}

/**
 * Makes the display copy, in the browser, upright and with no EXIF: the decoders apply the EXIF orientation, and a
 * canvas knows nothing of the original's EXIF, so the JPEG it encodes has none: no date, no camera, no GPS.
 *
 * A phone can fail to decode its own biggest photos whole (a 50 MP Samsung's, AB#144), so a photo whose size can be
 * read is decoded straight to the copy's size. If that fails, an <img> decodes it and a canvas scales it, and last,
 * it's decoded whole as before. Each failure is logged; if all fail, the first one is thrown, with its name.
 */
export async function shrink(original: Blob, data?: Uint8Array): Promise<DisplayCopy> {
	const stored = data ? imageSize(data) : null;
	const target = stored ? copySize(stored) : null;
	const ways: [string, () => Promise<Decoded>][] = [];
	if (target) ways.push(['decoding at the smaller size', () => bitmap(original, target)]);
	if (typeof Image !== 'undefined') ways.push(['decoding in an image', () => image(original)]);
	ways.push(['decoding whole', () => bitmap(original)]);
	let first: unknown;
	for (const [way, decode] of ways) {
		let decoded: Decoded;
		try {
			decoded = await decode();
		} catch (error) {
			console.warn(`A photo failed ${way}:`, error);
			first ??= error;
			continue;
		}
		try {
			return await encode(decoded);
		} catch (error) {
			throw new PhotoStepFailed('encode', error);
		} finally {
			decoded.release();
		}
	}
	throw first;
}

async function bitmap(original: Blob, size?: { width: number; height: number }): Promise<Decoded> {
	const options: ImageBitmapOptions = { imageOrientation: 'from-image' };
	if (size) Object.assign(options, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
	const decoded = await createImageBitmap(original, options);
	return { source: decoded, width: decoded.width, height: decoded.height, release: () => decoded.close() };
}

async function image(original: Blob): Promise<Decoded> {
	const url = URL.createObjectURL(original);
	const img = new Image();
	img.src = url;
	try {
		await img.decode();
	} catch (error) {
		URL.revokeObjectURL(url);
		throw error;
	}
	// naturalWidth and naturalHeight are after the EXIF orientation, which drawing it applies too.
	return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

async function encode(decoded: Decoded): Promise<DisplayCopy> {
	const { width, height } = copySize({ width: decoded.width, height: decoded.height, orientation: null });
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d')!;
	// JPEG has no transparency: a PNG's clear parts go white, not black.
	context.fillStyle = '#ffffff';
	context.fillRect(0, 0, width, height);
	context.imageSmoothingQuality = 'high';
	context.drawImage(decoded.source, 0, 0, width, height);
	let jpeg: Blob | null = null;
	for (const quality of QUALITIES) {
		jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality });
		if (jpeg.size <= MOST_BYTES) break;
	}
	return { jpeg: jpeg!, width, height };
}
