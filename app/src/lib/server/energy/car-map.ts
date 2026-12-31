// The map of where the car's parked (AB#222, ADR 0007): OpenStreetMap's images, fetched by the Hub's server, only when
// the Car page's screen asks for them. Following OpenStreetMap's rules, each request says which app it is, an image is
// kept as long as its headers say, or 7 days without, and nothing's fetched ahead. Only the last place's images are kept,
// and nothing logged or sent to the screen says which they are.
import { randomUUID } from 'node:crypto';
import { MAP_HEIGHT, MAP_WIDTH, type CarMap, type CarMapState } from '#lib/car-place.ts';
import { whyFailed } from '../logs.ts';
import { timedFetch } from '../timed-fetch.ts';
import type { Position } from './car-place.ts';

const FILE = 'car-map.json';
const SERVER = 'https://tile.openstreetmap.org';
/** Names the app, with nothing personal. */
export const USER_AGENT = 'FamilyHub wall display';
const ZOOM = 16;
const SIZE = 256;
const ACROSS = 2 ** ZOOM;
export const MAP_KEEP_MS = 7 * 24 * 3600_000;
/** How long to wait after a failure, and the soonest an image is ever fetched again, whatever its headers say. */
export const MAP_RETRY_MS = 15 * 60_000;
const MAX_BYTES = 1_000_000;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface Tile {
	x: number;
	y: number;
	left: number;
	top: number;
}

interface KeptImage {
	x: number;
	y: number;
	type: string;
	/** Base64. */
	data: string;
	/** When to fetch it again, in milliseconds since 1970. */
	until: number;
}

/** The place being mapped. */
interface Shown {
	position: Position;
	tiles: Tile[];
	id: string;
	tries: number;
	failedAt: number;
}

export interface CarMapImages {
	/** Sets the place to map, or null for none, and deletes every image that isn't of it. */
	place(position: Position | null): Promise<void>;
	/** What the page shows of the place, or null when its images can't be fetched. Fetches nothing. */
	map(): CarMap | null;
	/**
	 * Whether the map's images can be shown, starting to fetch any that are missing or out of date. It never waits for
	 * OpenStreetMap: the browser only has a few connections to the Hub, and the next page needs one (AB#225).
	 */
	state(key: string): Promise<CarMapState>;
	/** One of the map's images, once they're ready. Fetches nothing. Null for another map's, or without it. */
	image(key: string, index: number): Promise<Pick<KeptImage, 'type' | 'data'> | null>;
}

export interface MapSources {
	files: { read: <T>(name: string) => Promise<T | null>; write: (name: string, value: unknown) => Promise<void> };
	clock: () => number;
}

/** The images that cover the map, with the position in its middle, and where each goes on the page. */
export function tilesFor({ latitude, longitude }: Position): Tile[] {
	const lat = (latitude * Math.PI) / 180;
	const left = Math.round(((longitude + 180) / 360) * ACROSS * SIZE - MAP_WIDTH / 2);
	const top = Math.round(((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * ACROSS * SIZE - MAP_HEIGHT / 2);
	const tiles: Tile[] = [];
	for (let y = Math.floor(top / SIZE); y * SIZE < top + MAP_HEIGHT; y++)
		for (let x = Math.floor(left / SIZE); x * SIZE < left + MAP_WIDTH; x++)
			tiles.push({ x: (x + ACROSS) % ACROSS, y, left: x * SIZE - left, top: y * SIZE - top });
	return tiles;
}

/** When an image should be fetched again, from its headers, or 7 days on without any. */
export function keepUntil(headers: Headers, now: number): number {
	const control = headers.get('cache-control')?.toLowerCase() ?? '';
	const maxAge = /(?:^|[\s,])max-age="?(\d+)/.exec(control);
	const expires = headers.get('expires');
	let ms = MAP_KEEP_MS;
	if (/no-store|no-cache/.test(control)) ms = 0;
	else if (maxAge) ms = (Number(maxAge[1]) - (Number(headers.get('age')) || 0)) * 1000;
	else if (expires !== null) {
		const sent = Date.parse(headers.get('date') ?? '');
		// A date that doesn't read, such as "0", means it's already out of date.
		ms = (Date.parse(expires) || 0) - (Number.isNaN(sent) ? now : sent);
	}
	return now + Math.max(ms, MAP_RETRY_MS);
}

export function createCarMap({ files, clock }: MapSources): CarMapImages {
	let kept: KeptImage[] = [];
	let loaded: Promise<void> | null = null;
	// One at a time, so the images are only ever fetched once, and an older file never replaces a newer one.
	let queue: Promise<void> = Promise.resolve();
	let shown: Shown | null = null;
	/** The place whose images are being fetched, or are next. */
	let fetching: Shown | null = null;

	const load = () =>
		(loaded ??= files.read<{ images?: KeptImage[] }>(FILE).then(
			(file) => void (kept = file?.images ?? []),
			(e: unknown) => console.error('Could not read the car’s map from disk:', e)
		));
	const find = (tile: Tile) => kept.find(({ x, y }) => x === tile.x && y === tile.y);
	const current = (tile: Tile) => (find(tile)?.until ?? -Infinity) > clock();
	const wanted = ({ x, y }: KeptImage) => !!shown?.tiles.some((tile) => tile.x === x && tile.y === y);
	// A new key after each failure has the screen ask again.
	const keyOf = ({ id, tries }: Shown) => `${id}-${tries}`;

	const save = () =>
		files
			.write(FILE, { images: kept })
			.catch((e: unknown) => console.error('Could not keep the car’s map on disk:', e));

	/** Fetches the images that are missing or out of date, stopping at the first that fails. */
	async function fetchMissing(of: Shown): Promise<void> {
		if (shown !== of) return;
		let fetched = false;
		for (const tile of of.tiles) {
			if (current(tile)) continue;
			try {
				const image = await fetchImage(tile, clock);
				// The car may have been parked somewhere else, or at home, since.
				if (shown !== of) break;
				kept = [...kept.filter(({ x, y }) => x !== tile.x || y !== tile.y), image];
				fetched = true;
			} catch (e) {
				if (of.failedAt === -Infinity) console.error('Could not fetch the car’s map:', whyFailed(e));
				of.failedAt = clock();
				if (!of.tiles.every(find)) of.tries++;
				break;
			}
		}
		if (shown === of && of.tiles.every(current)) of.failedAt = -Infinity;
		if (fetched) await save();
	}

	return {
		async place(position) {
			await load();
			const was = shown?.position;
			if (position?.latitude !== was?.latitude || position?.longitude !== was?.longitude)
				shown = position && {
					position,
					tiles: tilesFor(position),
					id: randomUUID().slice(0, 8),
					tries: 0,
					failedAt: -Infinity
				};
			const still = kept.filter(wanted);
			if (still.length === kept.length) return;
			kept = still;
			// Not waited for, as every page would be, while an image is being fetched.
			queue = queue.then(save);
		},
		map() {
			if (!shown) return null;
			if (clock() - shown.failedAt < MAP_RETRY_MS && !shown.tiles.every(find)) return null;
			const key = keyOf(shown);
			return {
				kind: 'images',
				key,
				images: shown.tiles.map(({ left, top }, i) => ({ src: `/api/car/map/${i}?key=${key}`, left, top }))
			};
		},
		async state(key) {
			await load();
			const of = shown;
			if (!of || keyOf(of) !== key) return 'failed';
			if (fetching !== of && !of.tiles.every(current) && clock() - of.failedAt >= MAP_RETRY_MS) {
				fetching = of;
				queue = queue
					.then(() => fetchMissing(of))
					.finally(() => {
						if (fetching === of) fetching = null;
					});
			}
			// Out-of-date ones are shown while new ones are fetched.
			if (of.tiles.every(find)) return 'ready';
			return fetching === of ? 'waiting' : 'failed';
		},
		async image(key, index) {
			await load();
			const tile = shown && keyOf(shown) === key ? shown.tiles[index] : undefined;
			const image = tile && find(tile);
			return image ? { type: image.type, data: image.data } : null;
		}
	};
}

/** One image. Its errors never say which, as they're logged. */
async function fetchImage({ x, y }: Tile, clock: () => number): Promise<KeptImage> {
	const response = await timedFetch(`${SERVER}/${ZOOM}/${x}/${y}.png`, {
		headers: { 'User-Agent': USER_AGENT },
		redirect: 'error'
	});
	if (!response.ok) throw new Error(`OpenStreetMap answered ${response.status}`);
	const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
	if (!TYPES.has(type)) throw new Error('OpenStreetMap didn’t send a PNG, JPEG or WebP');
	const bytes = Buffer.from(await response.arrayBuffer());
	if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new Error(`OpenStreetMap sent ${bytes.length} bytes`);
	return { x, y, type, data: bytes.toString('base64'), until: keepUntil(response.headers, clock()) };
}
