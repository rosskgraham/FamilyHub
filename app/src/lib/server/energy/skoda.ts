// The car, from Škoda's official MyŠkoda Public API (ADR 0007): its battery and range, and the rest of the Car page
// (AB#219). Everything Škoda-specific is in this file, and its picture in car-picture.ts. The key can also control
// charging and climate, but the Hub only reads, and never asks for the parking position. The number plate comes with
// `info` and is dropped here, like the VIN. Neither they nor the key go in an error, as errors are logged.
import type { CarChargingState, CarClimateState, CarOpening, CarReading } from '#lib/car.ts';
import type { CarRange } from '#lib/energy.ts';
import { RetryLater } from '../sync.ts';
import { timedFetch } from '../timed-fetch.ts';

const VEHICLES = 'https://public.api.connect.skoda-auto.cz/api/v1/vehicles';
const PARTS = 'charging,info,status,airConditioning,odometer';
const METRES_PER_MILE = 1609.344;

/** One answer: what the page shows, and where Škoda's picture of the car is, which stays on the server. */
export interface SkodaAnswer {
	reading: CarReading;
	pictureUrl: string | null;
}

/** What Škoda has said about the key itself. */
export interface KeyState {
	/** When it expires, as an ISO instant, from Škoda's latest answer that said. */
	expiresAt: string | null;
	/** True from Škoda refusing the key until it next accepts it. */
	refused: boolean;
}

// Škoda leaves out any part or field it couldn't get, and may add new values, so everything is checked as it's read.
type Part = Record<string, unknown>;
const part = (value: unknown): Part => (typeof value === 'object' && value !== null ? (value as Part) : {});
const number = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** An instant as ISO, or null if there isn't one that makes sense. */
function instant(value: unknown): string | null {
	const t = Date.parse(text(value) ?? '');
	return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** What one of Škoda's values means to the Hub, or null for one it doesn't know. */
function known<T>(value: unknown, meanings: Record<string, T>): T | null {
	return typeof value === 'string' && Object.hasOwn(meanings, value) ? meanings[value]! : null;
}

const wholeMiles = (metres: number | null) => (metres === null ? null : Math.round(metres / METRES_PER_MILE));

const OPENING: Record<string, CarOpening> = { OPEN: 'open', CLOSED: 'shut' };
const CLIMATE: Record<string, CarClimateState> = {
	OFF: 'off',
	HEATING: 'heating',
	HEATING_AUXILIARY: 'heating',
	COOLING: 'cooling',
	VENTILATION: 'ventilating'
};

/** Only what Škoda says for certain: a state that's missing or new is never read as unplugged. */
function chargingState(status: Part): CarChargingState | null {
	return (
		known(status.state, { CHARGING: 'charging', CHARGING_ERROR: 'error' } as const) ??
		known(status.plugConnectionState, { CONNECTED: 'plugged', DISCONNECTED: 'unplugged' } as const) ??
		known(status.state, { CONNECT_CABLE: 'unplugged' } as const)
	);
}

/** When charging finishes: Škoda's time for it, or the minutes left when the car sent the reading. */
function fullAt(status: Part, at: string | null): string | null {
	const minutes = number(status.remainingTimeToFullyChargedInMinutes);
	return (
		instant(status.fullyChargedAt) ??
		(at !== null && minutes !== null ? new Date(Date.parse(at) + minutes * 60_000).toISOString() : null)
	);
}

function celsius(target: Part): number | null {
	const value = number(target.value);
	if (value === null) return null;
	return known(target.unit, { CELSIUS: value, FAHRENHEIT: ((value - 32) * 5) / 9 });
}

/** On if either window's is. Off only if Škoda says so for each one the car has. */
function windowHeating({ front, rear }: Part): boolean | null {
	if (front === 'ON' || rear === 'ON') return true;
	const each = [front, rear].filter((state) => state !== 'UNSUPPORTED');
	return each.length > 0 && each.every((state) => state === 'OFF') ? false : null;
}

/** An open sunroof counts as a window. Shut only if Škoda says so for the sunroof too, or the car has none. */
function windows(sides: unknown, sunroof: unknown): CarOpening | null {
	if (sides === 'OPEN' || sunroof === 'OPEN') return 'open';
	return sides === 'CLOSED' && (sunroof === 'CLOSED' || sunroof === 'UNSUPPORTED') ? 'shut' : null;
}

/** Škoda's own names for what it left out, such as CHARGING_UNAVAILABLE: nothing else it sent goes in the log. */
function leftOut(response: unknown): string {
	const { errors } = part(response);
	const types = (Array.isArray(errors) ? errors : []).map((e) => text(part(e).type) ?? '');
	return types.filter((type) => /^[A-Z_]+$/.test(type)).join(', ');
}

/** Everything the Hub shows from one answer. With none of the car's parts there's nothing to show, so it's a failure. */
export function toAnswer(response: unknown): SkodaAnswer {
	const vehicle = part(part(response).vehicle);
	const parts = [vehicle.charging, vehicle.status, vehicle.airConditioning, vehicle.odometer].map(part);
	if (parts.every((p) => Object.keys(p).length === 0)) {
		const why = leftOut(response);
		throw new Error(`Škoda sent nothing about the car${why ? `: ${why}` : ''}`);
	}
	const [charging, status, climate, odometer] = parts as [Part, Part, Part, Part];
	const chargingStatus = part(charging.status);
	const battery = part(chargingStatus.battery);
	const overall = part(status.overall);
	const detail = part(status.detail);
	const chargingAt = instant(charging.carCapturedTimestamp);
	const km = (value: unknown) => {
		const n = number(value);
		return wholeMiles(n === null ? null : n * 1000);
	};
	return {
		reading: {
			name: text(vehicle.name),
			charging: {
				at: chargingAt,
				percent: number(battery.stateOfChargeInPercent),
				miles: wholeMiles(number(battery.remainingCruisingRangeInMeters)),
				limit: number(part(charging.settings).targetStateOfChargeInPercent),
				state: chargingState(chargingStatus),
				kw: number(chargingStatus.chargePowerInKw),
				milesAnHour: km(chargingStatus.chargingRateInKilometersPerHour),
				fullAt: fullAt(chargingStatus, chargingAt)
			},
			climate: {
				at: instant(climate.carCapturedTimestamp),
				state: known(climate.state, CLIMATE),
				target: celsius(part(climate.targetTemperature)),
				windowHeating: windowHeating(part(climate.windowHeating))
			},
			mileage: { at: instant(odometer.carCapturedTimestamp), miles: km(odometer.mileageInKm) },
			status: {
				at: instant(status.carCapturedTimestamp),
				locked: known(overall.locked, { YES: true, NO: false }),
				doors: known(overall.doors, OPENING),
				windows: windows(overall.windows, detail.sunroof),
				boot: known(detail.trunk, OPENING),
				bonnet: known(detail.bonnet, OPENING),
				lights: known(overall.lights, { ON: 'on', OFF: 'off' } as const)
			}
		},
		pictureUrl: text(vehicle.renderUrl)
	};
}

/** The battery and range shown on the Energy card and in Using now, or null without both. */
export function toRange({ charging }: CarReading): CarRange | null {
	const { percent, miles, at } = charging;
	return percent === null || miles === null ? null : { percent, miles, at };
}

/** How long a Retry-After header asks for, given as seconds or a date, or null without one. */
export function retryAfterMs(header: string | null, now: number): number | null {
	if (!header) return null;
	const ms = /^\d+$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - now;
	return Number.isNaN(ms) ? null : Math.max(0, ms);
}

/** Reads one car with an API key made in the MyŠkoda app. */
export class Skoda {
	readonly #vin: string;
	readonly #apiKey: string;
	#leftOut = '';
	readonly key: KeyState = { expiresAt: null, refused: false };

	constructor(vin: string, apiKey: string) {
		this.#vin = vin;
		this.#apiKey = apiKey;
	}

	async read(): Promise<SkodaAnswer> {
		// Node's error for a header it can't send quotes the header, which would put the key in the log.
		if (!/^[\x21-\x7e]+$/.test(this.#apiKey)) throw new Error('SKODA_API_KEY has a character a key can’t have');
		const response = await timedFetch(`${VEHICLES}/${encodeURIComponent(this.#vin)}?include=${PARTS}`, {
			headers: { 'X-API-Key': this.#apiKey }
		});
		this.key.expiresAt = instant(response.headers.get('x-api-key-expires-at')) ?? this.key.expiresAt;
		if (response.status === 401) this.key.refused = true;
		if (!response.ok) {
			const why = `Škoda answered ${response.status}`;
			const wait = retryAfterMs(response.headers.get('retry-after'), Date.now());
			throw wait === null ? new Error(why) : new RetryLater(why, wait);
		}
		this.key.refused = false;
		const json = await body(response);
		const answer = toAnswer(json);
		// One line when what's left out changes, as the rest still shows.
		const missing = leftOut(json);
		if (missing && missing !== this.#leftOut) console.error(`Škoda left out part of the car: ${missing}`);
		this.#leftOut = missing;
		return answer;
	}
}

/** The answer's JSON. The parser's own error quotes what it was given, which can hold the VIN, so it's replaced. */
async function body(response: Response): Promise<unknown> {
	try {
		return await response.json();
	} catch (e) {
		throw e instanceof SyntaxError ? new Error('Škoda’s answer wasn’t JSON') : e;
	}
}
