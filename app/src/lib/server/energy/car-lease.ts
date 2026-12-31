// The car's lease (AB#223) as the Hub is told it, and the odometer's reading each day. The lease's dates and readings
// are settings (CAR_LEASE_START and the rest), never code: the repo is public.
import type { Lease, MileageReading } from '#lib/lease.ts';
import { dayKey, type DayKey } from '#lib/time.ts';

export interface LeaseSettings {
	CAR_LEASE_START?: string;
	CAR_LEASE_YEARS?: string;
	CAR_LEASE_MILES_PER_YEAR?: string;
	CAR_MILEAGE_READINGS?: string;
}

export interface LeaseConfig {
	lease: Lease;
	/** Readings known from elsewhere, such as MyŠkoda's trip history. */
	known: MileageReading[];
}

const isDay = (text: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T12:00:00Z`).toISOString().startsWith(text);
const wholeNumber = (text: string | undefined) =>
	text !== undefined && /^\d{1,7}$/.test(text.trim()) ? Number(text) : null;

/**
 * The lease from the settings, or null without them. A malformed setting is reported once by name through `bad`,
 * never with its value, and read as missing. Without the first three there's no lease; the readings are optional.
 */
export function leaseFromSettings(settings: LeaseSettings, bad: (name: string) => void = () => {}): LeaseConfig | null {
	const { CAR_LEASE_START: start, CAR_LEASE_YEARS: years, CAR_LEASE_MILES_PER_YEAR: perYear } = settings;
	if (!start && !years && !perYear) return null;
	const miles = wholeNumber(perYear);
	const length = wholeNumber(years);
	if (!start || !isDay(start.trim())) bad('CAR_LEASE_START');
	if (length === null || length < 1 || length > 10) bad('CAR_LEASE_YEARS');
	if (miles === null || miles < 1) bad('CAR_LEASE_MILES_PER_YEAR');
	if (!start || !isDay(start.trim()) || length === null || length < 1 || length > 10 || miles === null || miles < 1)
		return null;
	return {
		lease: { start: start.trim(), years: length, milesPerYear: miles },
		known: knownReadings(settings.CAR_MILEAGE_READINGS, bad)
	};
}

/** "2026-04-01:2000,2026-05-01:3100". One that doesn't read makes the whole list missing. */
function knownReadings(text: string | undefined, bad: (name: string) => void): MileageReading[] {
	if (!text?.trim()) return [];
	const readings: MileageReading[] = [];
	for (const part of text.split(',')) {
		const [day, miles, ...rest] = part.trim().split(':');
		const count = wholeNumber(miles);
		if (rest.length > 0 || day === undefined || !isDay(day) || count === null) {
			bad('CAR_MILEAGE_READINGS');
			return [];
		}
		readings.push({ day, miles: count });
	}
	return readings;
}

/** Reports each setting once. */
export function onceByName(report: (name: string) => void): (name: string) => void {
	const seen = new Set<string>();
	return (name) => {
		if (seen.has(name)) return;
		seen.add(name);
		report(name);
	};
}

const FILE = 'car-mileage.json';

export interface MileageLog {
	/** Keeps the first reading of its day (Europe/London). Never fails: a day with no reading is simply missing. */
	record(at: string | null, miles: number | null): Promise<void>;
	readings(): Promise<MileageReading[]>;
}

export interface LogSources {
	files: { read: <T>(name: string) => Promise<T | null>; write: (name: string, value: unknown) => Promise<void> };
	clock: () => number;
}

export function createMileageLog({ files, clock }: LogSources): MileageLog {
	let kept: Record<DayKey, number> | null = null;
	let loaded: Promise<void> | null = null;
	let writing: Promise<void> = Promise.resolve();

	const load = () =>
		(loaded ??= files.read<Record<string, unknown>>(FILE).then(
			(file) => {
				kept = {};
				for (const [day, miles] of Object.entries(file ?? {}))
					if (isDay(day) && typeof miles === 'number' && Number.isFinite(miles)) kept[day] = miles;
			},
			(e: unknown) => {
				kept = {};
				console.error('Could not read the car’s mileage from disk:', e);
			}
		));

	return {
		async record(at, miles) {
			if (miles === null) return;
			await load();
			const day = dayKey(new Date(at ?? clock()));
			if (kept![day] !== undefined) return;
			kept![day] = miles;
			const copy = { ...kept };
			// One write at a time, in order, so a slow disk never swaps an older file in over a newer one.
			writing = writing
				.then(() => files.write(FILE, copy))
				.catch((e: unknown) => {
					console.error('Could not keep the car’s mileage on disk:', e);
				});
			await writing;
		},
		async readings() {
			await load();
			return Object.entries(kept!)
				.map(([day, miles]) => ({ day, miles }))
				.sort((a, b) => (a.day < b.day ? -1 : 1));
		}
	};
}
