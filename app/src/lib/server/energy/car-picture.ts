// Škoda's picture of the car, for the Car page (AB#219). The Hub's server fetches it, without the key and over https
// only, and keeps it in the data folder for 30 days, so the screen never asks Škoda for anything. The picture is
// Škoda's, and never goes in the repo. Its address isn't kept, logged or sent to the screen, as it could hold the VIN.
import { whyFailed } from '../logs.ts';
import { timedFetch } from '../timed-fetch.ts';

const FILE = 'car-picture.json';
export const PICTURE_KEEP_MS = 30 * 24 * 3600_000;
/** How long to wait after a failure, as often as the Hub reads the car. */
export const PICTURE_RETRY_MS = 15 * 60_000;
const MAX_REDIRECTS = 3;
const MAX_BYTES = 10_000_000;
// Not SVG, which can hold a script.
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface KeptPicture {
	/** When it was fetched, as an ISO instant. */
	at: string;
	type: string;
	/** Base64. */
	data: string;
}

export interface CarPicture {
	/** The picture kept, or null when there isn't one, or it's over 30 days old. */
	current(): Promise<KeptPicture | null>;
	/** Fetches the picture if there isn't one kept. Never fails: without a picture the page shows its drawing. */
	fetch(url: string | null): Promise<void>;
}

export interface PictureSources {
	files: { read: <T>(name: string) => Promise<T | null>; write: (name: string, value: unknown) => Promise<void> };
	clock: () => number;
}

export function createCarPicture({ files, clock }: PictureSources): CarPicture {
	let kept: KeptPicture | null = null;
	let loaded: Promise<void> | null = null;
	let inFlight: Promise<void> | null = null;
	let failedAt = -Infinity;

	const load = () =>
		(loaded ??= files.read<KeptPicture>(FILE).then(
			(k) => void (kept = k),
			(e: unknown) => console.error('Could not read the car’s picture from disk:', e)
		));

	async function current(): Promise<KeptPicture | null> {
		await load();
		return kept && clock() - Date.parse(kept.at) < PICTURE_KEEP_MS ? kept : null;
	}

	async function download(url: string): Promise<void> {
		try {
			kept = { at: new Date(clock()).toISOString(), ...(await picture(url)) };
		} catch (e) {
			// One line for a run of failures.
			if (failedAt === -Infinity) console.error('Could not fetch the car’s picture:', whyFailed(e));
			failedAt = clock();
			return;
		}
		failedAt = -Infinity;
		try {
			await files.write(FILE, kept);
		} catch (e) {
			console.error('Could not keep the car’s picture on disk:', e);
		}
	}

	return {
		current,
		async fetch(url) {
			if (!url || (await current()) || clock() - failedAt < PICTURE_RETRY_MS) return;
			inFlight ??= download(url).finally(() => (inFlight = null));
			await inFlight;
		}
	};
}

/** The picture at an address, following redirects itself so that every step is over https. */
async function picture(url: string): Promise<Pick<KeptPicture, 'type' | 'data'>> {
	let next = url;
	for (let i = 0; i <= MAX_REDIRECTS; i++) {
		if (new URL(next).protocol !== 'https:') throw new Error('Its address isn’t https');
		const response = await timedFetch(next, { redirect: 'manual' });
		const location = response.headers.get('location');
		if (response.status >= 300 && response.status < 400 && location) {
			next = new URL(location, next).href;
			continue;
		}
		if (!response.ok) throw new Error(`Its server answered ${response.status}`);
		const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
		if (!TYPES.has(type)) throw new Error('It isn’t a PNG, JPEG or WebP');
		const bytes = Buffer.from(await response.arrayBuffer());
		if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new Error(`It’s ${bytes.length} bytes`);
		return { type, data: bytes.toString('base64') };
	}
	throw new Error('Too many redirects');
}
