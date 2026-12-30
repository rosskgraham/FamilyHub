import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCarPicture, PICTURE_KEEP_MS, PICTURE_RETRY_MS } from './car-picture.ts';

const URL = 'https://pictures.example.test/secret-path/car.png';

describe('createCarPicture', () => {
	let now = 0;
	let respond: (url: string) => Response;
	let saved: Map<string, string>;
	const fetcher = vi.fn(async (url: string, _init?: RequestInit) => respond(url));
	const png = () => new Response('a picture', { headers: { 'content-type': 'image/png' } });
	const picture = () =>
		createCarPicture({
			files: {
				read: async <T>(name: string) => (saved.has(name) ? (JSON.parse(saved.get(name)!) as T) : null),
				write: async (name, value) => void saved.set(name, JSON.stringify(value))
			},
			clock: () => now
		});

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:15:00Z');
		saved = new Map();
		respond = png;
		fetcher.mockClear();
		vi.stubGlobal('fetch', fetcher);
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('fetches it with no headers, and keeps it on disk for 30 days, over a restart too', async () => {
		const first = picture();
		await first.fetch(URL);
		expect(fetcher.mock.calls[0]![1]?.headers).toBeUndefined();
		const kept = { at: '2026-10-28T08:15:00.000Z', type: 'image/png', data: btoa('a picture') };
		expect(await first.current()).toEqual(kept);

		const restarted = picture();
		now += PICTURE_KEEP_MS - 1;
		await restarted.fetch(URL);
		expect(await restarted.current()).toEqual(kept);
		expect(fetcher).toHaveBeenCalledTimes(1);

		now += 1;
		expect(await restarted.current()).toBeNull();
		await restarted.fetch(URL);
		expect(fetcher).toHaveBeenCalledTimes(2);
		expect(await restarted.current()).toMatchObject({ at: '2026-11-27T08:15:00.000Z' });
	});

	it('never asks over http, at first or on a redirect', async () => {
		await picture().fetch(URL.replace('https', 'http'));
		expect(fetcher).not.toHaveBeenCalled();

		respond = () => new Response(null, { status: 302, headers: { location: 'http://pictures.example.test/car.png' } });
		const redirected = picture();
		await redirected.fetch(URL);
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(await redirected.current()).toBeNull();
	});

	it('follows a redirect that stays on https', async () => {
		respond = (url) => (url === URL ? new Response(null, { status: 302, headers: { location: '/moved.png' } }) : png());
		const moved = picture();
		await moved.fetch(URL);
		expect(await moved.current()).not.toBeNull();
	});

	it.each<[string, () => Response]>([
		['an error', () => new Response('', { status: 404 })],
		['a web page', () => new Response('<p>', { headers: { 'content-type': 'text/html' } })],
		['an SVG, which can hold a script', () => new Response('<svg>', { headers: { 'content-type': 'image/svg+xml' } })],
		['nothing', () => new Response('', { headers: { 'content-type': 'image/png' } })],
		[
			'no connection',
			() => {
				throw new TypeError('fetch failed', { cause: new Error(`connect ${URL}`) });
			}
		]
	])('has none after %s, logs once without the address, and tries again later', async (_, bad) => {
		respond = bad;
		const p = picture();
		await p.fetch(URL);
		await p.fetch(URL);
		expect(await p.current()).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(1);
		now += PICTURE_RETRY_MS;
		await p.fetch(URL);
		expect(fetcher).toHaveBeenCalledTimes(2);
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(vi.mocked(console.error).mock.calls.flat().join(' ')).not.toContain('secret-path');
		respond = png;
		now += PICTURE_RETRY_MS;
		await p.fetch(URL);
		expect(await p.current()).not.toBeNull();
	});

	it('asks for nothing when Škoda gave no address', async () => {
		await picture().fetch(null);
		expect(fetcher).not.toHaveBeenCalled();
	});
});
