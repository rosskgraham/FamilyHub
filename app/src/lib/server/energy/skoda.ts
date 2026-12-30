// The car's battery and range, from Škoda's official MyŠkoda Public API (ADR 0007). Everything Škoda-specific is in this
// file. The key can also control charging and climate, but the Hub only reads, and asks only for the charging part, so
// it never receives where the car is parked. Neither the key nor the VIN goes in an error, as errors are logged.
import type { CarRange } from '#lib/energy.ts';
import { RetryLater } from '../sync.ts';
import { timedFetch } from '../timed-fetch.ts';

const VEHICLES = 'https://public.api.connect.skoda-auto.cz/api/v1/vehicles';
const METRES_PER_MILE = 1609.344;

/** Škoda leaves out any part or field it couldn't get, listing the parts in `errors`. */
export interface VehicleResponse {
	vehicle?: {
		charging?: {
			status?: { battery?: { remainingCruisingRangeInMeters?: number; stateOfChargeInPercent?: number } };
			carCapturedTimestamp?: string;
		};
	};
	errors?: { type?: string }[];
}

/** What Škoda has said about the key itself. */
export interface KeyState {
	/** When it expires, as an ISO instant, from Škoda's latest answer that said. */
	expiresAt: string | null;
	/** True from Škoda refusing the key until it next accepts it. */
	refused: boolean;
}

/** An instant as ISO, or null if there isn't one that makes sense. */
function instant(text: string | null | undefined): string | null {
	const t = Date.parse(text ?? '');
	return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** The battery and range from one reading. Without both there's nothing to show, so it's a failure. */
export function toRange(response: VehicleResponse): CarRange {
	const charging = response.vehicle?.charging;
	const metres = charging?.status?.battery?.remainingCruisingRangeInMeters;
	const percent = charging?.status?.battery?.stateOfChargeInPercent;
	if (typeof metres !== 'number' || typeof percent !== 'number') {
		// Only Škoda's own names for what's wrong, such as CHARGING_UNAVAILABLE: nothing else it sent goes in the log.
		const why = (response.errors ?? []).map((e) => e.type ?? '').filter((type) => /^[A-Z_]+$/.test(type));
		throw new Error(`Škoda sent no battery or range${why.length > 0 ? `: ${why.join(', ')}` : ''}`);
	}
	return { percent, miles: Math.round(metres / METRES_PER_MILE), at: instant(charging?.carCapturedTimestamp) };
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
	readonly key: KeyState = { expiresAt: null, refused: false };

	constructor(vin: string, apiKey: string) {
		this.#vin = vin;
		this.#apiKey = apiKey;
	}

	async range(): Promise<CarRange> {
		// Node's error for a header it can't send quotes the header, which would put the key in the log.
		if (!/^[\x21-\x7e]+$/.test(this.#apiKey)) throw new Error('SKODA_API_KEY has a character a key can’t have');
		const response = await timedFetch(`${VEHICLES}/${encodeURIComponent(this.#vin)}?include=charging`, {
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
		return toRange(await body(response));
	}
}

/** The answer's JSON. The parser's own error quotes what it was given, which can hold the VIN, so it's replaced. */
async function body(response: Response): Promise<VehicleResponse> {
	try {
		return ((await response.json()) ?? {}) as VehicleResponse;
	} catch (e) {
		throw e instanceof SyntaxError ? new Error('Škoda’s answer wasn’t JSON') : e;
	}
}
