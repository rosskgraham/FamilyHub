import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_HEIGHT, MAP_WIDTH } from '#lib/car-place.ts';
import { createCarMap, keepUntil, MAP_KEEP_MS, MAP_RETRY_MS, tilesFor, USER_AGENT } from './car-map.ts';

// Made-up places in the sea.
const PLACE = { latitude: 50.3, longitude: -3.4 };
const FAR = { latitude: 50.4, longitude: -3.4 };
const MINUTE = 60_000;

describe('tilesFor', () => {
	it('covers the whole map, with the position in its middle', () => {
		for (let i = 0; i < 200; i++) {
			const at = { latitude: PLACE.latitude + i * 0.00037, longitude: PLACE.longitude + i * 0.00053 };
			const tiles = tilesFor(at);
			expect(Math.min(...tiles.map((t) => t.left))).toBeLessThanOrEqual(0);
			expect(Math.min(...tiles.map((t) => t.top))).toBeLessThanOrEqual(0);
			expect(Math.max(...tiles.map((t) => t.left + 256))).toBeGreaterThanOrEqual(MAP_WIDTH);
			expect(Math.max(...tiles.map((t) => t.top + 256))).toBeGreaterThanOrEqual(MAP_HEIGHT);
			// None that wouldn't be seen.
			for (const { left, top } of tiles) {
				expect(left > -256 && left < MAP_WIDTH).toBe(true);
				expect(top > -256 && top < MAP_HEIGHT).toBe(true);
			}
			// The position, worked back from the image under the middle of the map.
			const { x, y, left, top } = tiles[0]!;
			const across = x + (MAP_WIDTH / 2 - left) / 256;
			const down = y + (MAP_HEIGHT / 2 - top) / 256;
			expect((across / 2 ** 16) * 360 - 180).toBeCloseTo(at.longitude, 4);
			const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * down) / 2 ** 16))) * 180) / Math.PI;
			expect(lat).toBeCloseTo(at.latitude, 4);
		}
	});
});

describe('keepUntil', () => {
	const now = Date.parse('2026-10-28T08:15:00Z');
	it.each<[Record<string, string>, number]>([
		[{}, MAP_KEEP_MS],
		[{ 'cache-control': 'public, max-age=86400, stale-if-error=604800' }, 24 * 60 * MINUTE],
		[{ 'cache-control': 'max-age=86400', age: '3600', expires: 'Wed, 28 Oct 2026 08:16:00 GMT' }, 23 * 60 * MINUTE],
		[{ expires: 'Wed, 28 Oct 2026 10:15:00 GMT' }, 120 * MINUTE],
		// Counted from the server's own clock.
		[{ expires: 'Wed, 28 Oct 2026 10:15:00 GMT', date: 'Wed, 28 Oct 2026 09:15:00 GMT' }, 60 * MINUTE],
		// Never sooner than the wait after a failure.
		[{ expires: '0' }, MAP_RETRY_MS],
		[{ 'cache-control': 'no-cache' }, MAP_RETRY_MS]
	])('keeps one with %j for %i ms', (headers, ms) => {
		expect(keepUntil(new Headers(headers), now) - now).toBe(ms);
	});
});

describe('createCarMap', () => {
	let now = 0;
	let respond: (url: string) => Response | Promise<Response>;
	let saved: Map<string, string>;
	const fetcher = vi.fn(async (url: string, _init?: RequestInit) => respond(url));
	const png = (headers: Record<string, string> = {}) =>
		new Response('an image', { headers: { 'content-type': 'image/png', ...headers } });
	const make = () =>
		createCarMap({
			files: {
				read: async <T>(name: string) => (saved.has(name) ? (JSON.parse(saved.get(name)!) as T) : null),
				write: async (name, value) => void saved.set(name, JSON.stringify(value))
			},
			clock: () => now
		});
	const shown = (map: ReturnType<typeof make>) => {
		const m = map.map();
		if (m?.kind !== 'images') throw new Error('No map');
		return m;
	};
	/** Has the images fetched, and waits until the Hub's done with them, including any that are only out of date. */
	const fetched = async (map: ReturnType<typeof make>, key: string) => {
		await vi.waitFor(async () => expect(await map.state(key)).not.toBe('waiting'));
		await new Promise((resolve) => setTimeout(resolve));
	};
	/** Asks for every image once they're fetched, as the page does. */
	const open = async (map: ReturnType<typeof make>) => {
		const { key, images } = shown(map);
		await fetched(map, key);
		return Promise.all(images.map((_, i) => map.image(key, i)));
	};

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:15:00Z');
		saved = new Map();
		respond = () => png();
		fetcher.mockClear();
		vi.stubGlobal('fetch', fetcher);
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('fetches each image once, only when asked, naming the app and nothing else', async () => {
		const map = make();
		await map.place(PLACE);
		const { images } = shown(map);
		expect(fetcher).not.toHaveBeenCalled();
		const got = await open(map);
		expect(got).toEqual(images.map(() => ({ type: 'image/png', data: btoa('an image') })));
		const asked = fetcher.mock.calls.map(([url]) => url);
		expect(asked).toEqual(tilesFor(PLACE).map(({ x, y }) => `https://tile.openstreetmap.org/16/${x}/${y}.png`));
		for (const [, init] of fetcher.mock.calls) expect(init?.headers).toEqual({ 'User-Agent': USER_AGENT });
		expect(USER_AGENT).toMatch(/^FamilyHub [a-z ]+$/);
	});

	it('keeps them 7 days without headers, over a restart, then fetches them again', async () => {
		const map = make();
		await map.place(PLACE);
		await open(map);
		const each = fetcher.mock.calls.length;
		now += MAP_KEEP_MS - 1;
		const restarted = make();
		await restarted.place(PLACE);
		await open(restarted);
		expect(fetcher).toHaveBeenCalledTimes(each);
		now += 1;
		await open(restarted);
		expect(fetcher).toHaveBeenCalledTimes(each * 2);
	});

	it('keeps them as long as their headers say', async () => {
		respond = () => png({ 'cache-control': 'max-age=3600' });
		const map = make();
		await map.place(PLACE);
		await open(map);
		const each = fetcher.mock.calls.length;
		now += 59 * MINUTE;
		await open(map);
		expect(fetcher).toHaveBeenCalledTimes(each);
		now += MINUTE;
		await open(map);
		expect(fetcher).toHaveBeenCalledTimes(each * 2);
	});

	it('still shows out-of-date images when new ones can’t be fetched', async () => {
		const map = make();
		await map.place(PLACE);
		await open(map);
		now += MAP_KEEP_MS;
		respond = () => new Response('', { status: 503 });
		expect(await open(map)).not.toContain(null);
		expect(map.map()).not.toBeNull();
	});

	it.each<[string, () => Response | Promise<Response>]>([
		['an error', () => new Response('', { status: 429 })],
		['a web page', () => new Response('<p>', { headers: { 'content-type': 'text/html' } })],
		['nothing', () => new Response('', { headers: { 'content-type': 'image/png' } })],
		['no connection', () => Promise.reject(new TypeError('fetch failed'))]
	])('has no map after %s, asks once and logs once, and tries again later', async (_, bad) => {
		respond = bad;
		const map = make();
		await map.place(PLACE);
		const { key } = shown(map);
		expect(new Set(await open(map))).toEqual(new Set([null]));
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(map.map()).toBeNull();

		now += MAP_RETRY_MS;
		// A new key, so the screen asks again.
		expect(shown(map).key).not.toBe(key);
		await open(map);
		expect(fetcher).toHaveBeenCalledTimes(2);
		expect(console.error).toHaveBeenCalledTimes(1);

		respond = () => png();
		now += MAP_RETRY_MS;
		expect(await open(map)).not.toContain(null);
		expect(map.map()).not.toBeNull();
	});

	it('deletes the old place’s images, even ones still being fetched, and won’t serve them for the new one', async () => {
		const map = make();
		await map.place(PLACE);
		const { key } = shown(map);
		let answer = (_: Response) => {};
		respond = () => new Promise((resolve) => (answer = resolve));
		expect(await map.state(key)).toBe('waiting');
		await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
		await map.place(FAR);
		answer(png());
		await new Promise((resolve) => setTimeout(resolve));
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(await map.image(key, 0)).toBeNull();

		respond = () => png();
		await open(map);
		const wanted = tilesFor(FAR).map(({ x, y }) => `${x}/${y}`);
		const kept = () =>
			(JSON.parse(saved.get('car-map.json')!).images as { x: number; y: number }[]).map((t) => `${t.x}/${t.y}`);
		expect(kept().sort()).toEqual(wanted.sort());
		await map.place(null);
		await vi.waitFor(() => expect(kept()).toEqual([]));
		expect(map.map()).toBeNull();
	});

	// AB#225: a browser has few connections to the Hub, so none is held while OpenStreetMap is slow.
	it('answers at once while the images are being fetched, asks for each once, and has them when they come', async () => {
		const answers: (() => void)[] = [];
		respond = () => new Promise((resolve) => answers.push(() => resolve(png())));
		const map = make();
		await map.place(PLACE);
		const { key, images } = shown(map);
		// Nothing's answered yet, so these would never come back if they waited.
		for (let i = 0; i < 3; i++) expect(await map.state(key)).toBe('waiting');
		expect(await map.image(key, 0)).toBeNull();
		for (let i = 0; i < images.length; i++) {
			await vi.waitFor(() => expect(answers).toHaveLength(i + 1));
			expect(await map.state(key)).toBe('waiting');
			answers[i]!();
		}
		await vi.waitFor(async () => expect(await map.state(key)).toBe('ready'));
		expect(shown(map).key).toBe(key);
		expect(await map.image(key, 0)).not.toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(images.length);
	});

	it('shows out-of-date images at once while new ones are fetched', async () => {
		const map = make();
		await map.place(PLACE);
		const { key } = shown(map);
		await open(map);
		now += MAP_KEEP_MS;
		respond = () => new Promise(() => {});
		expect(await map.state(key)).toBe('ready');
		expect(await map.image(key, 0)).not.toBeNull();
	});

	it('says the map failed when it can’t be fetched, or it’s another place’s', async () => {
		respond = () => Promise.reject(new TypeError('fetch failed'));
		const map = make();
		expect(await map.state('')).toBe('failed');
		await map.place(PLACE);
		const { key } = shown(map);
		expect(await map.state(key)).toBe('waiting');
		await vi.waitFor(async () => expect(await map.state(key)).toBe('failed'));
		expect(map.map()).toBeNull();
	});
});
