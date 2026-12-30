import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readJson, writeJson } from '../store.ts';
import { createMileageLog, leaseFromSettings, onceByName } from './car-lease.ts';

const good = {
	CAR_LEASE_START: '2026-03-01',
	CAR_LEASE_YEARS: '4',
	CAR_LEASE_MILES_PER_YEAR: '15000',
	CAR_MILEAGE_READINGS: '2026-04-01:2000,2026-05-01:3100'
};

describe('leaseFromSettings', () => {
	it('reads the lease and the known readings', () => {
		expect(leaseFromSettings(good)).toEqual({
			lease: { start: '2026-03-01', years: 4, milesPerYear: 15_000 },
			known: [
				{ day: '2026-04-01', miles: 2000 },
				{ day: '2026-05-01', miles: 3100 }
			]
		});
	});

	it('is nothing without the settings, and says nothing about it', () => {
		const bad = vi.fn();
		expect(leaseFromSettings({}, bad)).toBeNull();
		expect(bad).not.toHaveBeenCalled();
	});

	it('needs the readings no more than the rest', () => {
		expect(leaseFromSettings({ ...good, CAR_MILEAGE_READINGS: undefined })?.known).toEqual([]);
	});

	it('names a malformed setting, never its value, and reads it as missing', () => {
		const bad = vi.fn();
		expect(leaseFromSettings({ ...good, CAR_LEASE_START: '2026-02-30' }, bad)).toBeNull();
		expect(leaseFromSettings({ ...good, CAR_LEASE_YEARS: 'four' }, bad)).toBeNull();
		expect(leaseFromSettings({ ...good, CAR_LEASE_MILES_PER_YEAR: '0' }, bad)).toBeNull();
		expect(bad.mock.calls.flat()).toEqual(['CAR_LEASE_START', 'CAR_LEASE_YEARS', 'CAR_LEASE_MILES_PER_YEAR']);
	});

	it('drops a malformed list of readings but keeps the lease', () => {
		const bad = vi.fn();
		expect(leaseFromSettings({ ...good, CAR_MILEAGE_READINGS: '2026-04-01:2000,oops' }, bad)?.known).toEqual([]);
		expect(bad).toHaveBeenCalledWith('CAR_MILEAGE_READINGS');
	});

	it('is reported once by name', () => {
		const report = vi.fn();
		const once = onceByName(report);
		once('CAR_LEASE_START');
		once('CAR_LEASE_START');
		once('CAR_LEASE_YEARS');
		expect(report.mock.calls.flat()).toEqual(['CAR_LEASE_START', 'CAR_LEASE_YEARS']);
	});
});

describe('the mileage log', () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'car-mileage-'));
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await rm(dir, { recursive: true, force: true });
	});

	const open = (clock = () => Date.parse('2026-12-30T12:00:00Z')) =>
		createMileageLog({
			files: { read: (name) => readJson(name, dir), write: (name, value) => writeJson(name, value, dir) },
			clock
		});

	it('keeps the first reading of each day, by the day in the UK', async () => {
		const log = open();
		await log.record('2026-12-29T23:30:00Z', 7300); // In winter the UK is on GMT, so still 29 Dec.
		await log.record('2026-12-29T23:50:00Z', 7305);
		await log.record('2026-12-30T08:00:00Z', 7150);
		expect(await log.readings()).toEqual([
			{ day: '2026-12-29', miles: 7300 },
			{ day: '2026-12-30', miles: 7150 }
		]);
	});

	it('uses the clock’s day when the car gave no time, and ignores no reading', async () => {
		const log = open();
		await log.record(null, 7150);
		await log.record(null, null);
		expect(await log.readings()).toEqual([{ day: '2026-12-30', miles: 7150 }]);
	});

	it('survives a restart, and a day with no reading is missing', async () => {
		await open().record('2026-12-20T08:00:00Z', 7000);
		await open().record('2026-12-22T08:00:00Z', 7100);
		expect(await open().readings()).toEqual([
			{ day: '2026-12-20', miles: 7000 },
			{ day: '2026-12-22', miles: 7100 }
		]);
	});

	it('survives a damaged file, keeping it aside', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await writeFile(join(dir, 'car-mileage.json'), '{not json');
		const log = open();
		await log.record('2026-12-30T08:00:00Z', 7150);
		expect(await log.readings()).toEqual([{ day: '2026-12-30', miles: 7150 }]);
		expect((await readdir(dir)).some((f) => f.startsWith('car-mileage.json.damaged-'))).toBe(true);
		expect(JSON.parse(await readFile(join(dir, 'car-mileage.json'), 'utf8'))).toEqual({ '2026-12-30': 7150 });
	});

	it('ignores entries in the file that aren’t a day and a number', async () => {
		await writeFile(join(dir, 'car-mileage.json'), JSON.stringify({ '2026-12-20': 7000, nope: 1, '2026-12-21': 'x' }));
		expect(await open().readings()).toEqual([{ day: '2026-12-20', miles: 7000 }]);
	});
});
