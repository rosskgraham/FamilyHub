import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { whyFailed } from '../logs.ts';
import { createSync, forgetSyncs, RetryLater } from '../sync.ts';
import { CommandFailed, retryAfterMs, Skoda, toAnswer, toRange } from './skoda.ts';

// Made up, in the shape of a VIN, a key and a number plate.
const VIN = 'TMBTESTVIN0000001';
const KEY = 'pretend-key-123';
const PLATE = 'ZZ99 ZZZ';
const PICTURE = `https://pictures.example.test/${VIN}.png`;

/**
 * An answer in the shape Škoda's specification gives, with the battery, range and mileage it answered with on
 * 30 December 2026. The VIN, key, plate, name and picture are made up.
 */
const answer = () => ({
	vehicle: {
		vin: VIN,
		name: 'Test car',
		licensePlate: PLATE,
		renderUrl: PICTURE,
		charging: {
			isVehicleInSavedLocation: false,
			status: {
				state: 'CONNECT_CABLE',
				plugConnectionState: 'DISCONNECTED',
				battery: { remainingCruisingRangeInMeters: 206000, stateOfChargeInPercent: 53 }
			} as Record<string, unknown>,
			settings: { targetStateOfChargeInPercent: 80 },
			carCapturedTimestamp: '2026-12-30T11:03:44Z'
		} as Record<string, unknown>,
		status: {
			overall: { doorsLocked: 'YES', locked: 'YES', doors: 'CLOSED', windows: 'CLOSED', lights: 'OFF' } as Record<
				string,
				unknown
			>,
			detail: { sunroof: 'UNSUPPORTED', trunk: 'CLOSED', bonnet: 'CLOSED' } as Record<string, unknown>,
			carCapturedTimestamp: '2026-12-30T10:00:00Z'
		} as Record<string, unknown>,
		airConditioning: {
			state: 'OFF',
			targetTemperature: { value: 18, unit: 'CELSIUS' },
			windowHeating: { front: 'OFF', rear: 'OFF' },
			carCapturedTimestamp: '2026-12-30T10:30:00Z'
		} as Record<string, unknown>,
		odometer: { mileageInKm: 11729, carCapturedTimestamp: '2026-12-30T09:00:00Z' } as Record<string, unknown>
	} as Record<string, unknown> & Record<'charging' | 'status' | 'airConditioning' | 'odometer', Record<string, unknown>>
});
const EXPIRES = { 'X-API-Key-Expires-At': '2027-06-28T10:29:00Z' };

/** What the Hub reads from the answer with its charging status changed. */
const charging = (status: Record<string, unknown>, at: string | undefined = '2026-12-30T11:03:44Z') => {
	const a = answer();
	a.vehicle.charging = { status, carCapturedTimestamp: at };
	return toAnswer(a).reading.charging;
};
/** ...and with its doors, windows and lights changed. */
const status = (overall: Record<string, unknown>, detail: Record<string, unknown> = {}) => {
	const a = answer();
	const was = a.vehicle.status as Record<'overall' | 'detail', Record<string, unknown>>;
	a.vehicle.status = { overall: { ...was.overall, ...overall }, detail: { ...was.detail, ...detail } };
	return toAnswer(a).reading.status;
};
const climate = (part: Record<string, unknown>) => {
	const a = answer();
	a.vehicle.airConditioning = part;
	return toAnswer(a).reading.climate;
};

describe('toAnswer', () => {
	it('reads every part, each with when the car sent it', () => {
		expect(toAnswer(answer())).toEqual({
			reading: {
				name: 'Test car',
				charging: {
					at: '2026-12-30T11:03:44.000Z',
					percent: 53,
					miles: 128,
					limit: 80,
					state: 'unplugged',
					kw: null,
					milesAnHour: null,
					fullAt: null
				},
				climate: {
					at: '2026-12-30T10:30:00.000Z',
					state: 'off',
					target: 18,
					windowHeating: false,
					readyAt: null
				},
				mileage: { at: '2026-12-30T09:00:00.000Z', miles: 7288 },
				status: {
					at: '2026-12-30T10:00:00.000Z',
					locked: true,
					doors: 'shut',
					windows: 'shut',
					boot: 'shut',
					bonnet: 'shut',
					lights: 'off'
				}
			},
			pictureUrl: PICTURE,
			position: null
		});
	});

	// AB#222.
	it('reads where it’s parked, without the house number or postcode, and that it’s moving', () => {
		const position = (parkingPosition: unknown) =>
			toAnswer({ vehicle: { ...answer().vehicle, parkingPosition } }).position;
		const parked = {
			state: 'PARKED',
			gpsCoordinates: { latitude: 51.5, longitude: -0.12 },
			formattedAddress: 'Orchard Way 12, ZZ1 1ZZ Sampleton, United Kingdom'
		};
		const at = { kind: 'parked', latitude: 51.5, longitude: -0.12 };
		expect(position(parked)).toEqual({ ...at, address: 'Orchard Way, Sampleton' });
		expect(position({ ...parked, formattedAddress: undefined })).toEqual({ ...at, address: null });
		expect(position({ state: 'IN_MOTION' })).toEqual({ kind: 'moving' });
		for (const none of [
			undefined,
			null,
			'NEW',
			{ ...parked, state: 'BRAND_NEW' },
			{ ...parked, gpsCoordinates: undefined },
			{ ...parked, gpsCoordinates: { latitude: 51.5 } },
			{ ...parked, gpsCoordinates: { latitude: 91, longitude: 0 } }
		])
			expect(position(none)).toBeNull();
		// The rest still shows.
		expect(toAnswer({ vehicle: { ...answer().vehicle, parkingPosition: 7 } }).reading).toEqual(
			toAnswer(answer()).reading
		);
	});

	it.each(['charging', 'status', 'airConditioning', 'odometer'] as const)('reads the rest without %s', (missing) => {
		const names = { charging: 'charging', status: 'status', airConditioning: 'climate', odometer: 'mileage' } as const;
		const all = toAnswer(answer()).reading;
		const a = answer();
		for (const nothing of [undefined, null, {}, 'NEW', 7]) {
			(a.vehicle as Record<string, unknown>)[missing] = nothing;
			const { reading } = toAnswer(a);
			const { [names[missing]]: gone, ...rest } = reading;
			expect(Object.values(gone).every((value) => value === null)).toBe(true);
			expect(all).toMatchObject(rest);
		}
	});

	it('still has the battery and range when every new part is missing', () => {
		const status = { battery: { remainingCruisingRangeInMeters: 206000, stateOfChargeInPercent: 53 } };
		const { reading, pictureUrl } = toAnswer({ vehicle: { charging: { status } } });
		expect(toRange(reading)).toEqual({ percent: 53, miles: 128, at: null });
		expect(pictureUrl).toBeNull();
	});

	it('never throws for one field missing, or one the Hub doesn’t know, and reads the others the same', () => {
		/** Each field of the answer, as the path to it. */
		const paths = (value: unknown, path: string[] = []): string[][] =>
			typeof value === 'object' && value !== null
				? Object.entries(value).flatMap(([key, v]) => [[...path, key], ...paths(v, [...path, key])])
				: [];
		const flat = (value: object): unknown[] =>
			Object.values(value).flatMap((v: unknown) => (typeof v === 'object' && v !== null ? flat(v) : [v]));
		const all = flat(toAnswer(answer()).reading);
		for (const path of paths(answer().vehicle)) {
			for (const odd of [undefined, null, 'BRAND_NEW', { odd: true }, []]) {
				const a = answer();
				let at = a.vehicle as Record<string, unknown>;
				for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
				at[path.at(-1)!] = odd;
				const label = `${path.join('.')}: ${JSON.stringify(odd)}`;
				for (const [i, value] of flat(toAnswer(a).reading).entries())
					expect([all[i], null, 'BRAND_NEW'], label).toContain(value);
			}
		}
	});

	it.each([{}, null, 'text', { vehicle: {} }, { vehicle: { vin: VIN, name: 'Test car' } }])(
		'fails when there’s nothing about the car: %j',
		(response) => {
			expect(() => toAnswer(response)).toThrow('Škoda sent nothing about the car');
		}
	);

	it('names Škoda’s own reason, and nothing else it sent', () => {
		const errors = [{ type: 'CHARGING_UNAVAILABLE' }, { type: VIN }, null, 'text'];
		expect(() => toAnswer({ vehicle: {}, errors })).toThrow(/^Škoda sent nothing about the car: CHARGING_UNAVAILABLE$/);
	});

	it.each([
		[{ state: 'CHARGING', plugConnectionState: 'CONNECTED' }, 'charging'],
		[{ state: 'CHARGING_ERROR', plugConnectionState: 'CONNECTED' }, 'error'],
		[{ state: 'READY_FOR_CHARGING', plugConnectionState: 'CONNECTED' }, 'plugged'],
		[{ plugConnectionState: 'CONNECTED' }, 'plugged'],
		[{ plugConnectionState: 'DISCONNECTED' }, 'unplugged'],
		[{ state: 'CONNECT_CABLE' }, 'unplugged'],
		// Neither says, so it's never read as unplugged.
		[{ state: 'CONSERVING' }, null],
		[{ state: 'BRAND_NEW', plugConnectionState: 'BRAND_NEW' }, null],
		[{ state: 'toString' }, null],
		[{}, null]
	])('reads the charging state %j as %s', (given, state) => {
		expect(charging(given).state).toBe(state);
	});

	it('reads the charging power, the rate in miles an hour, and when it’s full', () => {
		const now = { state: 'CHARGING', chargePowerInKw: 7.2, chargingRateInKilometersPerHour: 29 };
		expect(charging({ ...now, fullyChargedAt: '2026-12-31T06:40:00Z' })).toMatchObject({
			kw: 7.2,
			milesAnHour: 18,
			fullAt: '2026-12-31T06:40:00.000Z'
		});
		// From the minutes left when the car sent it, if that's all there is.
		expect(charging({ ...now, remainingTimeToFullyChargedInMinutes: 60 }).fullAt).toBe('2026-12-30T12:03:44.000Z');
		expect(charging({ ...now, remainingTimeToFullyChargedInMinutes: 60 }, 'never').fullAt).toBeNull();
	});

	it.each([
		['YES', true],
		['NO', false],
		['UNKNOWN', null],
		['BRAND_NEW', null],
		[undefined, null]
	])('reads locked %s as %s', (locked, is) => {
		expect(status({ locked }).locked).toBe(is);
	});

	it('reads what’s open or on, and an open sunroof as a window', () => {
		expect(status({ doors: 'OPEN', lights: 'ON' }, { trunk: 'OPEN', bonnet: 'OPEN' })).toMatchObject({
			doors: 'open',
			windows: 'shut',
			boot: 'open',
			bonnet: 'open',
			lights: 'on'
		});
		expect(status({ windows: 'OPEN' }).windows).toBe('open');
		expect(status({ windows: 'CLOSED' }, { sunroof: 'OPEN' }).windows).toBe('open');
		expect(status({ windows: 'UNSUPPORTED' }, { sunroof: 'OPEN' }).windows).toBe('open');
		expect(status({ windows: 'CLOSED' }, { sunroof: 'CLOSED' }).windows).toBe('shut');
		// Nothing says the sunroof is shut.
		expect(status({ windows: 'CLOSED' }, { sunroof: 'UNKNOWN' }).windows).toBeNull();
		expect(status({ windows: 'UNKNOWN' }, { sunroof: 'CLOSED' }).windows).toBeNull();
	});

	it.each([
		['HEATING', 'heating'],
		['HEATING_AUXILIARY', 'heating'],
		['COOLING', 'cooling'],
		['VENTILATION', 'ventilating'],
		['OFF', 'off'],
		['UNKNOWN', null]
	])('reads the climate state %s as %s', (state, is) => {
		expect(climate({ state }).state).toBe(is);
	});

	it('reads the target temperature in Celsius, whichever unit it comes in', () => {
		expect(climate({ targetTemperature: { value: 68, unit: 'FAHRENHEIT' } }).target).toBe(20);
		expect(climate({ targetTemperature: { value: 68, unit: 'KELVIN' } }).target).toBeNull();
	});

	it.each([
		['ON', 'OFF', true],
		['OFF', 'ON', true],
		['OFF', 'UNSUPPORTED', false],
		['OFF', 'UNKNOWN', null],
		['UNSUPPORTED', 'UNSUPPORTED', null],
		[undefined, undefined, null]
	])('reads window heating %s at the front and %s at the back as %s', (front, rear, is) => {
		expect(climate({ windowHeating: { front, rear } }).windowHeating).toBe(is);
	});

	// AB#220.
	it('reads when the car expects to reach its temperature', () => {
		const at = '2026-12-30T08:30:00Z';
		expect(climate({ state: 'HEATING', estimatedReachOfTargetTemperatureAt: at }).readyAt).toBe(
			'2026-12-30T08:30:00.000Z'
		);
		expect(climate({ state: 'HEATING', estimatedReachOfTargetTemperatureAt: 'soon' }).readyAt).toBeNull();
		expect(climate({ state: 'HEATING' }).readyAt).toBeNull();
	});
});

describe('toRange', () => {
	const range = (battery: Record<string, number>) =>
		toRange(toAnswer({ vehicle: { charging: { status: { battery } } } }).reading);

	it('gives the battery, the range in whole miles, and when the car sent them', () => {
		expect(toRange(toAnswer(answer()).reading)).toEqual({ percent: 53, miles: 128, at: '2026-12-30T11:03:44.000Z' });
	});

	it('takes an empty battery as a reading, not as missing', () => {
		expect(range({ remainingCruisingRangeInMeters: 0, stateOfChargeInPercent: 0 })).toMatchObject({
			percent: 0,
			miles: 0
		});
	});

	it('is nothing without both', () => {
		expect(range({ stateOfChargeInPercent: 53 })).toBeNull();
		expect(range({ remainingCruisingRangeInMeters: 206000 })).toBeNull();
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

	it('asks once for all six parts, with the key in X-API-Key', async () => {
		const skoda = new Skoda(VIN, KEY);
		expect((await skoda.read()).reading.charging).toMatchObject({ percent: 53, miles: 128 });
		expect(fetcher).toHaveBeenCalledTimes(1);
		const [url, init] = fetcher.mock.calls[0]!;
		expect(url).toBe(
			`https://public.api.connect.skoda-auto.cz/api/v1/vehicles/${VIN}?include=charging,info,status,airConditioning,odometer,parkingPosition`
		);
		expect(init?.headers).toEqual({ 'X-API-Key': KEY });
		expect(init?.method).toBeUndefined();
		expect(skoda.key).toEqual({ expiresAt: '2027-06-28T10:29:00.000Z', refused: false });
	});

	it('knows the key is refused after a 401, until Škoda next accepts it', async () => {
		const skoda = new Skoda(VIN, KEY);
		respond = () => new Response('{}', { status: 401 });
		await expect(skoda.read()).rejects.toThrow('Škoda answered 401');
		expect(skoda.key.refused).toBe(true);
		// A failure that says nothing about the key leaves it as it was.
		respond = () => new Response('', { status: 503 });
		await expect(skoda.read()).rejects.toThrow('Škoda answered 503');
		expect(skoda.key.refused).toBe(true);
		respond = () => Response.json(answer(), { headers: EXPIRES });
		await skoda.read();
		expect(skoda.key.refused).toBe(false);
	});

	it('passes on how long a 429 says to wait', async () => {
		respond = () => new Response('{}', { status: 429, headers: { ...EXPIRES, 'Retry-After': '1800' } });
		const error = await new Skoda(VIN, KEY).read().catch((e: unknown) => e);
		expect(error).toBeInstanceOf(RetryLater);
		expect(error).toMatchObject({ message: 'Škoda answered 429', waitMs: 1_800_000 });
	});

	// Through the sync, as that's what writes the log.
	it.each<[string, string, () => Response]>([
		['nothing about the car', KEY, () => Response.json({ vehicle: { vin: VIN }, errors: [{ type: VIN }] })],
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
		const sync = createSync({ name: 'Škoda', fetch: () => skoda.read(), everyMs: 900_000, logOnce: true });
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

	// AB#220: the only commands, against a pretend Škoda.
	describe('commands', () => {
		const AC = `https://public.api.connect.skoda-auto.cz/api/v1/vehicles/${VIN}/air-conditioning`;
		beforeEach(() => {
			respond = () => new Response(null, { status: 202 });
		});

		it('starts heating to 21 °C, allowed off the car’s battery', async () => {
			await new Skoda(VIN, KEY).startClimate();
			expect(fetcher).toHaveBeenCalledTimes(1);
			const [url, init] = fetcher.mock.calls[0]!;
			expect(url).toBe(`${AC}/start`);
			expect(init?.method).toBe('POST');
			expect(init?.headers).toEqual({ 'X-API-Key': KEY, 'Content-Type': 'application/json' });
			expect(JSON.parse(String(init?.body))).toEqual({
				targetTemperature: { value: 21, unit: 'CELSIUS' },
				airConditioningWithoutExternalPower: true
			});
		});

		it('stops it', async () => {
			await new Skoda(VIN, KEY).stopClimate();
			expect(fetcher).toHaveBeenCalledTimes(1);
			const [url, init] = fetcher.mock.calls[0]!;
			expect(url).toBe(`${AC}/stop`);
			expect(init).toMatchObject({ method: 'POST', headers: { 'X-API-Key': KEY } });
			expect(init?.body).toBeUndefined();
		});

		it('can send nothing else: no other method sends a request but the read', () => {
			expect(Object.getOwnPropertyNames(Skoda.prototype).sort()).toEqual([
				'constructor',
				'read',
				'startClimate',
				'stopClimate'
			]);
		});

		it.each([
			[409, 'refused'],
			[400, 'refused'],
			[401, 'refused'],
			[429, 'busy'],
			[500, 'unreachable'],
			[503, 'unreachable']
		] as const)('fails on a %i, as %s, without trying again', async (code, why) => {
			respond = () => new Response(`${VIN} ${KEY}`, { status: code, headers: { 'Retry-After': '1' } });
			const skoda = new Skoda(VIN, KEY);
			for (const send of [() => skoda.startClimate(), () => skoda.stopClimate()]) {
				fetcher.mockClear();
				const error = await send().catch((e: unknown) => e);
				expect(error).toBeInstanceOf(CommandFailed);
				expect(error).toMatchObject({ why, message: `Škoda answered ${code}` });
				expect(fetcher).toHaveBeenCalledTimes(1);
			}
			expect(skoda.key.refused).toBe(code === 401);
		});

		it('fails without trying again when Škoda can’t be reached, and never says the key or VIN', async () => {
			respond = () => {
				throw new TypeError('fetch failed', { cause: new Error(`${AC}/start ${KEY}`) });
			};
			const error = await new Skoda(VIN, KEY).startClimate().catch((e: unknown) => e);
			expect(error).toBeInstanceOf(CommandFailed);
			expect(error).toMatchObject({ why: 'unreachable' });
			expect(fetcher).toHaveBeenCalledTimes(1);
			expect(whyFailed(error)).not.toContain(VIN.slice(0, 8));
			expect(whyFailed(error)).not.toContain(KEY.slice(0, 8));
		});

		it('sends nothing with a key that can’t be a header', async () => {
			const error = await new Skoda(VIN, `${KEY}\nx`).startClimate().catch((e: unknown) => e);
			expect(error).toMatchObject({ why: 'refused' });
			expect(fetcher).not.toHaveBeenCalled();
			expect(whyFailed(error)).not.toContain(KEY.slice(0, 8));
		});
	});

	it('logs what Škoda leaves out once, until it changes', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const skoda = new Skoda(VIN, KEY);
		respond = () => Response.json({ ...answer(), errors: [{ type: 'ODOMETER_UNAVAILABLE', description: VIN }] });
		await skoda.read();
		await skoda.read();
		expect(error.mock.calls).toEqual([['Škoda left out part of the car: ODOMETER_UNAVAILABLE']]);
	});
});
