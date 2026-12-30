import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSync, forgetSyncs, RetryLater } from '../sync.ts';
import { retryAfterMs, Skoda, toRange, type VehicleResponse } from './skoda.ts';

// Made up, in the shape of a VIN and a key.
const VIN = 'TMBTESTVIN0000001';
const KEY = 'pretend-key-123';

/**
 * The figures Škoda answered with on 30 December 2026, in the shape its specification gives. The VIN and key are made up,
 * and parts of the charging status the Hub doesn't read are left out.
 */
const answer = () => ({
	vehicle: {
		vin: VIN,
		charging: {
			isVehicleInSavedLocation: false,
			status: {
				state: 'CONNECT_CABLE',
				battery: { remainingCruisingRangeInMeters: 206000, stateOfChargeInPercent: 53 } as Record<string, number>
			},
			carCapturedTimestamp: '2026-12-30T11:03:44Z'
		}
	}
});
const EXPIRES = { 'X-API-Key-Expires-At': '2027-06-28T10:29:00Z' };

describe('toRange', () => {
	it('gives the battery, the range in whole miles, and when the car sent them', () => {
		expect(toRange(answer())).toEqual({ percent: 53, miles: 128, at: '2026-12-30T11:03:44.000Z' });
	});

	it('has no time when Škoda leaves it out', () => {
		const { charging } = answer().vehicle;
		expect(toRange({ vehicle: { charging: { status: charging.status } } }).at).toBeNull();
	});

	it('takes an empty battery as a reading, not as missing', () => {
		const flat = { remainingCruisingRangeInMeters: 0, stateOfChargeInPercent: 0 };
		expect(toRange({ vehicle: { charging: { status: { battery: flat } } } })).toMatchObject({ percent: 0, miles: 0 });
	});

	it.each<[string, VehicleResponse]>([
		['the range', { vehicle: { charging: { status: { battery: { stateOfChargeInPercent: 53 } } } } }],
		['the battery', { vehicle: { charging: { status: { battery: { remainingCruisingRangeInMeters: 206000 } } } } }],
		['the charging status', { vehicle: { charging: {} } }],
		['the charging part', { vehicle: {} }],
		['everything', {}]
	])('fails without %s', (_, response) => {
		expect(() => toRange(response)).toThrow('Škoda sent no battery or range');
	});

	it('names Škoda’s own reason, and nothing else it sent', () => {
		const errors = [{ type: 'CHARGING_UNAVAILABLE' }, { type: VIN }];
		expect(() => toRange({ vehicle: {}, errors })).toThrow(/^Škoda sent no battery or range: CHARGING_UNAVAILABLE$/);
	});
});

describe('retryAfterMs', () => {
	const now = Date.parse('2026-12-30T11:00:00Z');
	it.each([
		['120', 120_000],
		['Wed, 30 Dec 2026 11:05:00 GMT', 300_000],
		['Wed, 30 Dec 2026 10:00:00 GMT', 0],
		['soon', null],
		[null, null]
	])('reads %s as %s ms', (header, ms) => {
		expect(retryAfterMs(header, now)).toBe(ms);
	});
});

describe('Skoda', () => {
	let respond: () => Response | Promise<Response>;
	const fetcher = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve().then(() => respond()));

	beforeEach(() => {
		respond = () => Response.json(answer(), { headers: EXPIRES });
		fetcher.mockClear();
		vi.stubGlobal('fetch', fetcher);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		forgetSyncs();
	});

	it('asks only for the charging part, with the key in X-API-Key', async () => {
		const skoda = new Skoda(VIN, KEY);
		expect(await skoda.range()).toMatchObject({ percent: 53, miles: 128 });
		expect(fetcher).toHaveBeenCalledTimes(1);
		const [url, init] = fetcher.mock.calls[0]!;
		expect(url).toBe(`https://public.api.connect.skoda-auto.cz/api/v1/vehicles/${VIN}?include=charging`);
		expect(init?.headers).toEqual({ 'X-API-Key': KEY });
		expect(init?.method).toBeUndefined();
		expect(skoda.key).toEqual({ expiresAt: '2027-06-28T10:29:00.000Z', refused: false });
	});

	it('knows the key is refused after a 401, until Škoda next accepts it', async () => {
		const skoda = new Skoda(VIN, KEY);
		respond = () => new Response('{}', { status: 401 });
		await expect(skoda.range()).rejects.toThrow('Škoda answered 401');
		expect(skoda.key.refused).toBe(true);
		// A failure that says nothing about the key leaves it as it was.
		respond = () => new Response('', { status: 503 });
		await expect(skoda.range()).rejects.toThrow('Škoda answered 503');
		expect(skoda.key.refused).toBe(true);
		respond = () => Response.json(answer(), { headers: EXPIRES });
		await skoda.range();
		expect(skoda.key.refused).toBe(false);
	});

	it('passes on how long a 429 says to wait', async () => {
		respond = () => new Response('{}', { status: 429, headers: { ...EXPIRES, 'Retry-After': '1800' } });
		const error = await new Skoda(VIN, KEY).range().catch((e: unknown) => e);
		expect(error).toBeInstanceOf(RetryLater);
		expect(error).toMatchObject({ message: 'Škoda answered 429', waitMs: 1_800_000 });
	});

	// Through the sync, as that's what writes the log.
	it.each<[string, string, () => Response]>([
		['a missing charging part', KEY, () => Response.json({ vehicle: { vin: VIN }, errors: [{ type: VIN }] })],
		['a 429', KEY, () => new Response(VIN, { status: 429, headers: { 'Retry-After': '60' } })],
		['a 500', KEY, () => new Response(VIN, { status: 500 })],
		['a refused key', KEY, () => new Response(KEY, { status: 401 })],
		['an answer that isn’t JSON', KEY, () => new Response(`${VIN} ${KEY}`)],
		[
			'a network failure',
			KEY,
			() => {
				throw new TypeError('fetch failed', { cause: new Error(`https://example.test/vehicles/${VIN}`) });
			}
		],
		['a key that can’t be a header', `${KEY}\nx`, () => Response.json(answer())]
	])('logs one line for a run of failures, without the key or the VIN: %s', async (_, key, response) => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		respond = response;
		const skoda = new Skoda(VIN, key);
		const sync = createSync({ name: 'Škoda', fetch: () => skoda.range(), everyMs: 900_000, logOnce: true });
		await sync.refresh();
		await sync.refresh();
		expect((await sync.read()).error).toBeInstanceOf(Error);
		expect(error).toHaveBeenCalledTimes(1);
		const logged = error.mock.calls.flat().join(' ');
		expect(logged).toContain('Škoda sync failing');
		// Not even the start of either: the JSON parser's own error quotes the first few characters.
		expect(logged).not.toContain(VIN.slice(0, 8));
		expect(logged).not.toContain(KEY.slice(0, 8));
	});
});
