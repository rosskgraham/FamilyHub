// Made-up rates, slots, usage and bill, as in the Energy mockups: the car charged overnight, and a slot this afternoon.
import { runningBill, type Bill, type ReportedDay } from '#lib/bill.ts';
import { unknownCar, type CarPage, type CarReading } from '#lib/car.ts';
import type { CarPlace } from '#lib/car-place.ts';
import {
	halfHoursOf,
	type CarRange,
	type Charge,
	type ChargeReading,
	type HalfHourUse,
	type Live,
	type Rates,
	type Slot
} from '#lib/energy.ts';
import type { LeaseMileage } from '#lib/lease.ts';
import { addDays, dayKey, formatTime, ukTime } from '#lib/time.ts';

export const sampleTariff: { name: string; rates: Rates; standingCharge: number } = {
	name: 'Intelligent Octopus Go',
	rates: { peak: 27.4, offPeak: 7.5 },
	standingCharge: 47.25
};

// kWh for each wall-clock Half-hour from 00:00.
const HOUSE = [
	0.18, 0.15, 0.14, 0.14, 0.13, 0.13, 0.14, 0.13, 0.13, 0.14, 0.15, 0.16, 0.32, 0.45, 0.52, 0.48, 0.42, 0.3, 0.22, 0.2,
	0.19, 0.2, 0.21, 0.24, 0.3, 0.28, 0.22, 0.2, 0.2, 0.21, 0.24, 0.3, 0.38, 0.45, 0.62, 0.7, 0.66, 0.55, 0.48, 0.42, 0.4,
	0.38, 0.36, 0.33, 0.3, 0.27, 0.24, 0.2
];
const CAR = [3.4, 3.4, 3.4, 3.4, 3.4, 3.4, 1.2, ...Array<number>(41).fill(0)];

export function sampleSlots(now: Date): Slot[] {
	const today = dayKey(now);
	return [
		{
			from: ukTime(today, '13:00').toISOString(),
			to: ukTime(today, '14:30').toISOString()
		}
	];
}

/** A day's use up to `until`, with the Half-hour it's in only partly used. */
function day(key: string, until: Date): HalfHourUse[] {
	const use: HalfHourUse[] = [];
	for (const from of halfHoursOf(key)) {
		if (from >= until) break;
		const [hour, minute] = formatTime(from).split(':').map(Number) as [number, number];
		const i = hour * 2 + (minute >= 30 ? 1 : 0);
		const part = Math.min(1, (until.getTime() - from.getTime()) / (30 * 60_000));
		use.push({
			from: from.toISOString(),
			house: Math.round(HOUSE[i]! * part * 100) / 100,
			car: Math.round(CAR[i]! * part * 100) / 100
		});
	}
	return use;
}

export function sampleUsage(now: Date): {
	today: HalfHourUse[];
	yesterday: HalfHourUse[];
	live: Live;
} {
	const today = dayKey(now);
	return {
		today: day(today, now),
		yesterday: day(addDays(today, -1), ukTime(today, '00:00')),
		live: { watts: 800, car: 'plugged' }
	};
}

// The sample car's battery, and its charge before the night's charging.
const BATTERY_KWH = 77;
const START_PERCENT = 52;
const LIMIT = 80;
const READING_MS = 10 * 60_000;

/**
 * The sample car's charge, read every 10 minutes since midnight while it's been plugged in: rising with the night's
 * charging in CAR, then holding at its limit.
 */
export function sampleCharge(now: Date): { charge: Charge; chargeToday: ChargeReading[] } {
	const midnight = ukTime(dayKey(now), '00:00').getTime();
	const chargeToday: ChargeReading[] = [];
	for (let t = midnight; t <= now.getTime(); t += READING_MS) {
		const halves = (t - midnight) / (30 * 60_000);
		let kwh = 0;
		for (let i = 0; i < Math.ceil(halves) && i < CAR.length; i++) kwh += CAR[i]! * Math.min(1, halves - i);
		const percent = Math.min(LIMIT, START_PERCENT + (kwh / BATTERY_KWH) * 100);
		chargeToday.push({ at: new Date(t).toISOString(), percent: Math.round(percent * 10) / 10 });
	}
	const last = chargeToday.at(-1)!;
	return { charge: { ...last, limit: LIMIT }, chargeToday };
}

/** The sample car's battery and range as Škoda would give them, read 5 minutes ago. */
export function sampleRange(now: Date): CarRange {
	return { percent: LIMIT, miles: 194, at: new Date(now.getTime() - 5 * 60_000).toISOString() };
}

const ago = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

/**
 * The sample Car page, with the mockup's figures (AB#219): read 23 minutes ago and not plugged in. The previews are its
 * other cases: `charging` in a Smart-charging slot, `open` with things left open, and `unknown` with nothing read; and
 * the Mileage tile's (AB#223) `over` pace and `early`, too soon to say where it's heading; and pre-heating's (AB#220):
 * `asking` the car, `heating` with its ready time, the battery too `low`, and `failed`. `part-known` has four of what
 * can be left open or on not known (AB#222), and `samplePlace` has more.
 */
export function sampleCar(now: Date, preview: string | null = null): CarPage {
	const at = ago(now, 23);
	const reading: CarReading = {
		name: 'Family car',
		charging: { ...unknownCar.charging, at, percent: 53, miles: 128, limit: 80, state: 'unplugged' },
		climate: { at, state: 'off', target: 18, windowHeating: false, readyAt: null },
		mileage: { at, miles: 7350 },
		status: { at, locked: true, doors: 'shut', windows: 'shut', boot: 'shut', bonnet: 'shut', lights: 'off' }
	};
	const car: Extract<CarPage, { kind: 'car' }> = {
		kind: 'car',
		reading,
		silentSince: null,
		atHome: false,
		slots: [],
		picture: null,
		climateAsk: null,
		sample: true,
		lease: null
	};
	// Pre-heating (AB#220), as in board D: asked, heating, the battery too low, and didn't start.
	if (preview === 'asking') return { ...car, climateAsk: { kind: 'asking', command: 'start', since: ago(now, 0) } };
	if (preview === 'heating') {
		const climate = {
			at: ago(now, 1),
			state: 'heating',
			target: 21,
			windowHeating: false,
			readyAt: ago(now, -15)
		} as const;
		return { ...car, reading: { ...reading, climate } };
	}
	if (preview === 'low')
		return { ...car, reading: { ...reading, charging: { ...reading.charging, percent: 15, miles: 36 } } };
	if (preview === 'failed')
		return { ...car, climateAsk: { kind: 'failed', command: 'start', why: 'silent', at: ago(now, 0) } };
	if (preview === 'charging') {
		const fullAt = ukTime(addDays(dayKey(now), 1), '06:40').toISOString();
		const charging = { at: ago(now, 5), percent: 62, miles: 150, limit: 80, kw: 7.2, milesAnHour: 18, fullAt };
		return {
			...car,
			reading: { ...reading, charging: { ...charging, state: 'charging' } },
			atHome: true,
			slots: [{ from: ago(now, 30), to: ago(now, -60) }]
		};
	}
	if (preview === 'open') {
		const status = { ...reading.status, locked: false, doors: 'open', windows: 'open', boot: 'open' } as const;
		return { ...car, reading: { ...reading, status: { ...status, bonnet: 'open', lights: 'on' } } };
	}
	if (preview === 'part-known') {
		const status = { ...reading.status, doors: null, windows: null, boot: null, bonnet: null };
		return { ...car, reading: { ...reading, status } };
	}
	if (preview === 'unknown') return { ...car, reading: unknownCar, silentSince: ago(now, 24 * 60) };
	// The mockup's made-up lease (AB#223): 4 years from 1 Mar 2026, so 60,000 miles by 1 Mar 2030, 9,900 at an even pace today.
	const lease: LeaseMileage = {
		allowance: 60_000,
		pace: 9900,
		over: -2550,
		end: '2030-03-01',
		heading: { kind: 'projected', miles: 46_400 }
	};
	if (preview === 'over') {
		const mileage = { at, miles: 10_600 };
		const over = { ...lease, over: 700, heading: { kind: 'projected', miles: 62_300 } } as const;
		return { ...car, reading: { ...reading, mileage }, lease: over };
	}
	if (preview === 'early')
		return { ...car, lease: { ...lease, heading: { kind: 'from', day: addDays(dayKey(now), 14) } } };
	return { ...car, lease };
}

/**
 * Where the sample car is (AB#222), with the mockup's made-up address and drawn map. The previews are its other cases:
 * at `home`, as it is while `charging`; `moving`, or `moving-home` when it was last parked there; `last-seen`, with an
 * address too long for its line; `no-map`, when the images can't be fetched; and `unknown`.
 */
export function samplePlace(preview: string | null = null): CarPlace {
	const away = {
		kind: 'away',
		seen: 'parked',
		address: 'Orchard Way, Sampleton',
		map: { kind: 'drawn' }
	} as const;
	if (preview === 'home' || preview === 'charging') return { kind: 'home', seen: 'parked' };
	if (preview === 'moving') return { ...away, seen: 'moving', address: null };
	if (preview === 'moving-home') return { kind: 'home', seen: 'moving' };
	if (preview === 'last-seen')
		return { ...away, seen: 'last-seen', address: 'Upper Orchard Way North, Sampleton-under-Longwood' };
	if (preview === 'no-map') return { ...away, map: null };
	if (preview === 'unknown') return { kind: 'unknown', moving: false };
	return away;
}

/**
 * A bill period that started on the 1st of the month, as in mockup A: every day before yesterday as Octopus might have
 * costed it, and yesterday and today from the sample usage. The last bill covered the month before.
 */
export function sampleBill(now: Date): Bill {
	const today = dayKey(now);
	const start = `${today.slice(0, 8)}01`;
	const reported: ReportedDay[] = [];
	for (let day = start; day < addDays(today, -1); day = addDays(day, 1))
		reported.push({ day, houseKwh: 13.5, houseCost: 330, carKwh: 15, carCost: 112.5, standing: 47.25 });
	const yesterday = addDays(today, -1);
	const use = [...day(yesterday, ukTime(today, '00:00')), ...day(today, now)];
	const lastBill = { from: addDays(start, -30), to: addDays(start, -1), gross: 15240 };
	return runningBill({
		period: { start, lastBill },
		reported,
		use,
		rates: sampleTariff.rates,
		slots: sampleSlots(now),
		standingCharge: sampleTariff.standingCharge,
		now
	});
}
