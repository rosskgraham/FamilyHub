// The car's lease (AB#223): how far the odometer is ahead of or behind an even pace through the lease's allowance, and
// where it's heading by the lease's end at the recent rate. The lease's dates and readings are settings, never code.
import { addDays, type DayKey } from './time.ts';

export interface Lease {
	/** The day the car was handed over, with the odometer at about zero. */
	start: DayKey;
	years: number;
	milesPerYear: number;
}

export interface MileageReading {
	day: DayKey;
	miles: number;
}

export type Heading =
	/** Where the odometer ends up, rounded to 100, at the rate of the last 60 days. */
	| { kind: 'projected'; miles: number }
	/** Too few days of readings: the first day it can be worked out. */
	| { kind: 'from'; day: DayKey };

export interface LeaseMileage {
	/** The allowance for the whole lease. */
	allowance: number;
	/** Where an even pace would be today, unrounded. */
	pace: number;
	/** Miles ahead of the pace (over) or behind it (under), rounded to 10. */
	over: number;
	/** The lease's last day. */
	end: DayKey;
	heading: Heading;
}

/** The window the rate is taken over, and the fewest days it can be taken from. */
export const RATE_DAYS = 60;
export const MIN_RATE_DAYS = 14;

const DAY_MS = 24 * 3600_000;
const daysBetween = (from: DayKey, to: DayKey) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The same date `years` later (29 Feb goes to 1 Mar). */
export function addYears(day: DayKey, years: number): DayKey {
	const date = new Date(`${day}T12:00:00Z`);
	date.setUTCFullYear(date.getUTCFullYear() + years);
	return date.toISOString().slice(0, 10);
}

/** The lease's last day: the start, `years` on. */
export const leaseEnd = (lease: Lease): DayKey => addYears(lease.start, lease.years);

function heading(now: MileageReading, others: MileageReading[], end: DayKey): Heading {
	const before = others.filter((r) => r.day < now.day);
	const wanted = addDays(now.day, -RATE_DAYS);
	// The nearest to 60 days before; of two as near, the older one.
	const from = before.reduce<MileageReading | null>((best, r) => {
		if (!best) return r;
		const [a, b] = [Math.abs(daysBetween(r.day, wanted)), Math.abs(daysBetween(best.day, wanted))];
		return a < b || (a === b && r.day < best.day) ? r : best;
	}, null);
	const days = from ? daysBetween(from.day, now.day) : 0;
	if (!from || days < MIN_RATE_DAYS) {
		const first = before.reduce((day, r) => (r.day < day ? r.day : day), now.day);
		return { kind: 'from', day: addDays(first, MIN_RATE_DAYS) };
	}
	const rate = Math.max(0, now.miles - from.miles) / days;
	const projected = now.miles + rate * Math.max(0, daysBetween(now.day, end));
	return { kind: 'projected', miles: Math.round(projected / 100) * 100 };
}

/**
 * Today's mileage against the lease. `readings` are every other reading known, the ones set by hand first and the Hub's
 * daily ones after, which win for the same day; `latest` is the odometer now. Null before the lease starts and after it ends.
 */
export function leaseMileage(
	lease: Lease,
	readings: MileageReading[],
	latest: MileageReading,
	today: DayKey
): LeaseMileage | null {
	const end = leaseEnd(lease);
	if (today < lease.start || today > end) return null;
	const allowance = lease.milesPerYear * lease.years;
	const pace = (allowance * daysBetween(lease.start, today)) / daysBetween(lease.start, end);
	// A day the Hub has read itself wins over one set by hand.
	const others = new Map<DayKey, number>();
	for (const r of readings) if (r.day !== latest.day) others.set(r.day, r.miles);
	return {
		allowance,
		pace,
		over: Math.round((latest.miles - pace) / 10) * 10,
		end,
		heading: heading(
			latest,
			[...others].map(([day, miles]) => ({ day, miles })),
			end
		)
	};
}
