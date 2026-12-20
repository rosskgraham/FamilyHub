import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ReportedDay } from '#lib/bill.ts';
import type { ChargeReading, HalfHourUse } from '#lib/energy.ts';
import { migrate, transaction } from '../sqlite.ts';

// Half-hours of House use and Car charging, added up from the Zappi's history, and the car's charge while it was plugged
// in, and the days Octopus has costed for This bill. Not the Hub's own data: the usage and the costed days can all be
// fetched again from myenergi and Octopus, and the charge only draws a line on the chart, so it's in its own database,
// away from the nightly backup (ADR 0007).

export interface UsageStore {
	/** The Half-hours starting from `from` and before `to`, in time order. */
	between(from: Date, to: Date): HalfHourUse[];
	/** Adds or replaces Half-hours. One with fewer minutes than already kept is ignored, so a partial fetch can't undo a full one. */
	save(halves: (HalfHourUse & { minutes: number })[]): void;
	/** The charge readings from `from` and before `to`, in time order. */
	chargeBetween(from: Date, to: Date): ChargeReading[];
	/** Keeps a reading, once however often it's saved, and forgets readings older than `before`. */
	saveCharge(reading: ChargeReading, before: Date): void;
	/** The days Octopus has costed from `from` to `to`, both included, in day order. */
	daysBetween(from: string, to: string): ReportedDay[];
	/** Adds or replaces days Octopus has costed. */
	saveDays(days: ReportedDay[]): void;
	close(): void;
}

// Each step brings the database up to the next version; `user_version` says how far it's got.
const MIGRATIONS = [
	`CREATE TABLE half_hours (
		start TEXT PRIMARY KEY,
		house REAL NOT NULL,
		car REAL NOT NULL,
		minutes INTEGER NOT NULL
	);`,
	`CREATE TABLE charge_readings (
		at TEXT PRIMARY KEY,
		percent REAL NOT NULL
	);`,
	// Costs in pence, before VAT, as Octopus gives them (AB#174).
	`CREATE TABLE octopus_days (
		day TEXT PRIMARY KEY,
		house_kwh REAL NOT NULL,
		house_cost REAL NOT NULL,
		car_kwh REAL NOT NULL,
		car_cost REAL NOT NULL,
		standing REAL NOT NULL
	);`
];

/** Opens the database at `path`, creating and upgrading it as needed. `:memory:` keeps it in memory. */
export function openUsageStore(path: string): UsageStore {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	db.exec('PRAGMA journal_mode = WAL;');
	migrate(db, MIGRATIONS);

	const select = db.prepare('SELECT start, house, car FROM half_hours WHERE start >= ? AND start < ? ORDER BY start');
	const upsert = db.prepare(
		`INSERT INTO half_hours (start, house, car, minutes) VALUES (?, ?, ?, ?)
		ON CONFLICT (start) DO UPDATE SET house = excluded.house, car = excluded.car, minutes = excluded.minutes
		WHERE excluded.minutes >= half_hours.minutes`
	);
	const selectCharge = db.prepare('SELECT at, percent FROM charge_readings WHERE at >= ? AND at < ? ORDER BY at');
	const insertCharge = db.prepare(
		'INSERT INTO charge_readings (at, percent) VALUES (?, ?) ON CONFLICT (at) DO NOTHING'
	);
	const pruneCharge = db.prepare('DELETE FROM charge_readings WHERE at < ?');
	const selectDays = db.prepare(
		`SELECT day, house_kwh AS houseKwh, house_cost AS houseCost, car_kwh AS carKwh, car_cost AS carCost, standing
		FROM octopus_days WHERE day >= ? AND day <= ? ORDER BY day`
	);
	const upsertDay = db.prepare(
		`INSERT OR REPLACE INTO octopus_days (day, house_kwh, house_cost, car_kwh, car_cost, standing)
		VALUES (?, ?, ?, ?, ?, ?)`
	);
	return {
		between(from, to) {
			const rows = select.all(from.toISOString(), to.toISOString()) as { start: string; house: number; car: number }[];
			return rows.map((r) => ({ from: r.start, house: r.house, car: r.car }));
		},
		save(halves) {
			transaction(db, () => {
				for (const h of halves) upsert.run(h.from, h.house, h.car, h.minutes);
			});
		},
		chargeBetween(from, to) {
			return selectCharge.all(from.toISOString(), to.toISOString()) as unknown as ChargeReading[];
		},
		saveCharge(reading, before) {
			transaction(db, () => {
				insertCharge.run(reading.at, reading.percent);
				pruneCharge.run(before.toISOString());
			});
		},
		daysBetween(from, to) {
			return selectDays.all(from, to) as unknown as ReportedDay[];
		},
		saveDays(days) {
			transaction(db, () => {
				for (const d of days) upsertDay.run(d.day, d.houseKwh, d.houseCost, d.carKwh, d.carCost, d.standing);
			});
		},
		close() {
			db.close();
		}
	};
}
