// Intelligent Octopus Go and what the Hub works out from it: whether it's cheap now, the next cheap time, and what each
// Half-hour cost.
import { addDays, dayKey, formatShortDate, formatTime, ukTime, type ClockFormat, type DayKey } from './time.ts';

/** The tariff's two prices, in pence per kWh, as Octopus reports them. */
export interface Rates {
	peak: number;
	offPeak: number;
}

/** A Smart-charging slot, planned or past, as ISO instants. */
export interface Slot {
	from: string;
	to: string;
}

/** The Off-peak window, in UK time, every night. Part of the tariff, not something Octopus's API gives. */
export const OFF_PEAK_FROM = '23:30';
export const OFF_PEAK_TO = '05:30';

/** Where the rates and Smart-charging slots came from. */
export type OctopusStatus =
	| { kind: 'sample' }
	| { kind: 'live'; updatedAt: string }
	| { kind: 'stale'; updatedAt: string | null }
	/** The account's tariff isn't Intelligent Octopus Go, so the Hub won't guess its times. */
	| { kind: 'unsupported'; tariff: string };

/** Where the usage came from: made up, fresh from the Zappi, or the Zappi hasn't reported since `updatedAt`. */
export type UsageStatus =
	{ kind: 'sample' } | { kind: 'live'; updatedAt: string } | { kind: 'stale'; updatedAt: string | null };

/** What the Car is doing, from the Zappi. */
export type CarState = 'unplugged' | 'plugged' | 'charging';

/** Live demand: what the whole house, car included, draws from the grid now. */
export interface Live {
	watts: number;
	car: CarState;
}

/** One Half-hour's House use and Car charging, in kWh. */
export interface HalfHourUse {
	/** The Half-hour's start, as an ISO instant. */
	from: string;
	house: number;
	car: number;
}

const HALF_HOUR_MS = 30 * 60_000;

export type Band = 'off-peak' | 'slot' | 'peak';

export function inOffPeakWindow(at: Date): boolean {
	const time = formatTime(at);
	return time >= OFF_PEAK_FROM || time < OFF_PEAK_TO;
}

/** Whether `at` is in the Off-peak window, else a Smart-charging slot, else Peak. */
export function bandAt(at: Date, slots: Slot[]): Band {
	if (inOffPeakWindow(at)) return 'off-peak';
	const t = at.getTime();
	return slots.some((s) => new Date(s.from).getTime() <= t && t < new Date(s.to).getTime()) ? 'slot' : 'peak';
}

export function rateAt(at: Date, rates: Rates, slots: Slot[]): number {
	return bandAt(at, slots) === 'peak' ? rates.peak : rates.offPeak;
}

/** A stretch of time at the Off-peak rate: an Off-peak window, a Smart-charging slot, or both back to back. */
export interface CheapTime {
	from: string;
	to: string;
	/** True when it's only Smart-charging slots, with no part of the Off-peak window. */
	slot: boolean;
}

/** The cheap times that overlap `from` to `until`, with touching ones joined, in time order. */
export function cheapTimes(from: Date, until: Date, slots: Slot[]): CheapTime[] {
	const all: { from: number; to: number; slot: boolean }[] = [];
	for (let day = addDays(dayKey(from), -1); day <= dayKey(until); day = addDays(day, 1)) {
		all.push({
			from: ukTime(day, OFF_PEAK_FROM).getTime(),
			to: ukTime(addDays(day, 1), OFF_PEAK_TO).getTime(),
			slot: false
		});
	}
	for (const s of slots)
		all.push({
			from: new Date(s.from).getTime(),
			to: new Date(s.to).getTime(),
			slot: true
		});
	all.sort((a, b) => a.from - b.from);

	const joined: typeof all = [];
	for (const c of all) {
		const last = joined.at(-1);
		if (last && c.from <= last.to) {
			last.to = Math.max(last.to, c.to);
			last.slot &&= c.slot;
		} else joined.push({ ...c });
	}
	return joined
		.filter((c) => c.to > from.getTime() && c.from < until.getTime())
		.map((c) => ({
			from: new Date(c.from).toISOString(),
			to: new Date(c.to).toISOString(),
			slot: c.slot
		}));
}

/** The cheap time `at` is in, if any, the next one after it, and the one after that. */
export function cheapNow(at: Date, slots: Slot[]): { current: CheapTime | null; next: CheapTime; then: CheapTime } {
	const times = cheapTimes(at, new Date(at.getTime() + 3 * 24 * 3600_000), slots);
	const current = times.find((c) => new Date(c.from) <= at) ?? null;
	// There's an Off-peak window every night, so there are always two more.
	const [next, then] = times.filter((c) => new Date(c.from) > at) as [CheapTime, CheapTime];
	return { current, next, then };
}

/** Every Half-hour's start in a UK day: 48, or 46 and 50 when the clocks change. */
export function halfHoursOf(day: DayKey): Date[] {
	const end = ukTime(addDays(day, 1), '00:00').getTime();
	const starts: Date[] = [];
	for (let t = ukTime(day, '00:00').getTime(); t < end; t += HALF_HOUR_MS) starts.push(new Date(t));
	return starts;
}

/** A day's usage added up, with costs in pence, usage only. */
export interface Totals {
	house: number;
	car: number;
	houseCost: number;
	carCost: number;
	/** The share of House use, 0 to 1, at the Off-peak rate. */
	houseOffPeak: number;
}

export function totals(use: HalfHourUse[], rates: Rates, slots: Slot[]): Totals {
	const t: Totals = {
		house: 0,
		car: 0,
		houseCost: 0,
		carCost: 0,
		houseOffPeak: 0
	};
	let cheapHouse = 0;
	for (const u of use) {
		const rate = rateAt(new Date(u.from), rates, slots);
		t.house += u.house;
		t.car += u.car;
		t.houseCost += u.house * rate;
		t.carCost += u.car * rate;
		if (rate === rates.offPeak) cheapHouse += u.house;
	}
	t.houseOffPeak = t.house > 0 ? cheapHouse / t.house : 0;
	return t;
}

/** For example "27.4p". */
export function formatPence(pence: number): string {
	return `${(Math.round(pence * 10) / 10).toFixed(1)}p`;
}

/** For example "£1.12". */
export function formatPounds(pence: number): string {
	return `£${(Math.round(pence) / 100).toFixed(2)}`;
}

/** For example "0.8 kW". */
export function formatKw(watts: number): string {
	return `${(watts / 1000).toFixed(1)} kW`;
}

/** For example "11.4 kWh". */
export function formatKwh(kwh: number): string {
	return `${kwh.toFixed(1)} kWh`;
}

export const carText: Record<CarState, string> = {
	unplugged: 'Car not plugged in',
	plugged: 'Car plugged in, not charging',
	charging: 'Car charging'
};

const rangeState: Record<CarState, string> = {
	unplugged: 'Not plugged in',
	plugged: 'Plugged in',
	charging: 'Charging'
};

/** The car's battery, as Octopus last heard from the car. */
export interface Charge {
	/** 0 to 100. */
	percent: number;
	/** When the car reported it, as an ISO instant. */
	at: string;
	/** Where charging stops, 0 to 100, or null if Octopus doesn't say. */
	limit: number | null;
}

/** The car's battery and range, from one reading by Škoda, so the two always agree. */
export interface CarRange {
	/** 0 to 100. */
	percent: number;
	/** Whole miles. */
	miles: number;
	/** When the car sent it, as an ISO instant, or null if Škoda didn't say. */
	at: string | null;
}

/** The key for Škoda's API when it needs Ross: it runs out soon, at an ISO instant, or it already has. */
export type CarKey = { kind: 'ending'; at: string } | { kind: 'ended' };

/** Škoda's key lasts about six months. The Hub says so from this long before it runs out. */
export const CAR_KEY_WARNING_MS = 14 * 24 * 3600_000;

/** What to say about Škoda's key now, from when it expires and whether Škoda has refused it. */
export function carKeyAt(at: Date, expiresAt: string | null, refused: boolean): CarKey | null {
	const left = expiresAt === null ? Infinity : Date.parse(expiresAt) - at.getTime();
	if (refused || left <= 0) return { kind: 'ended' };
	return left <= CAR_KEY_WARNING_MS ? { kind: 'ending', at: expiresAt! } : null;
}

/**
 * What the Energy card says needs Ross, or null. A sync failing for an hour comes first, as it leaves out more than
 * Škoda's key running out does.
 */
export function cardProblem(
	needsRoss: { octopus: string | null; zappi: string | null },
	carKey: CarKey | null,
	time: (at: string) => string
): string | null {
	const { octopus, zappi } = needsRoss;
	if (octopus && zappi) return `Energy not updating since ${time(octopus < zappi ? octopus : zappi)}`;
	if (octopus) return `Prices not updating since ${time(octopus)}`;
	if (zappi) return `Car charger quiet since ${time(zappi)}`;
	if (carKey?.kind === 'ending') return `Car key runs out ${formatShortDate(dayKey(new Date(carKey.at)))}`;
	return carKey ? 'Car key has run out' : null;
}

/** For example "80% · 194 mi". */
export function formatRange(range: CarRange): string {
	return `${Math.round(range.percent)}% · ${range.miles} mi`;
}

/** One reading of the car's charge, kept while it was plugged in, for the line over the usage chart. */
export interface ChargeReading {
	at: string;
	percent: number;
}

/** Readings further apart than this belong to separate plug-ins, so the line breaks between them. */
export const CHARGE_GAP_MS = 45 * 60_000;
/** A charge reading older than this says when it's from, rather than pass as current. */
export const CHARGE_STALE_MS = 30 * 60_000;

/** A point on the charge line: across the day from 0 to 1, and the charge from 0 to 100. */
export interface ChargePoint {
	x: number;
	percent: number;
}

/**
 * The day's readings as runs of points across the day, one run for each time the car was plugged in. A reading on its
 * own is a run of one, so it still shows.
 */
export function chargeLine(readings: ChargeReading[], day: DayKey): ChargePoint[][] {
	const start = ukTime(day, '00:00').getTime();
	const length = ukTime(addDays(day, 1), '00:00').getTime() - start;
	const runs: ChargePoint[][] = [];
	let last = -Infinity;
	for (const r of [...readings].sort((a, b) => a.at.localeCompare(b.at))) {
		const t = Date.parse(r.at);
		if (t < start || t >= start + length) continue;
		if (t - last > CHARGE_GAP_MS) runs.push([]);
		runs.at(-1)!.push({ x: (t - start) / length, percent: Math.min(100, Math.max(0, r.percent)) });
		last = t;
	}
	return runs;
}

/**
 * The Using now tile's line about the car, with its battery while it's plugged in: "Plugged in · 80%",
 * "Charging · 64%, up to 80%", or "Plugged in · 80% at 23:01" when the reading is old. One line, as the tile only
 * has room for three, so an old reading leaves out where charging stops. carText's when unplugged or there's no reading.
 *
 * With Škoda's reading, its battery and range instead, plugged in or not: "Not plugged in · 53% · 128 mi". An old one
 * says when it's from only while plugged in, as a parked car's range doesn't change.
 */
export function carLine(
	car: CarState,
	charge: Charge | null,
	at: Date,
	format: ClockFormat = '24h',
	range: CarRange | null = null
): string {
	if (range) {
		const line = `${rangeState[car]} · ${formatRange(range)}`;
		const old = car !== 'unplugged' && range.at !== null && at.getTime() - Date.parse(range.at) > CHARGE_STALE_MS;
		return old ? `${line} at ${formatTime(new Date(range.at!), format)}` : line;
	}
	if (car === 'unplugged' || !charge) return carText[car];
	const old = at.getTime() - Date.parse(charge.at) > CHARGE_STALE_MS;
	const state = car === 'charging' ? 'Charging' : 'Plugged in';
	const percent = `${Math.round(charge.percent)}%`;
	if (old) return `${state} · ${percent} at ${formatTime(new Date(charge.at), format)}`;
	const upTo = car === 'charging' && charge.limit !== null && charge.limit > charge.percent;
	return `${state} · ${percent}${upTo ? `, up to ${charge.limit}%` : ''}`;
}
