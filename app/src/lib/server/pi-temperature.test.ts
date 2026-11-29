import { beforeEach, describe, expect, it } from 'vitest';
import { warmth } from '#lib/pi-temperature.ts';
import { createTemperatureLog, piTemperature, readTemperature, record, resetHighest } from './pi-temperature.ts';

const reads = (value: string) => () => value;
const missing = () => {
	throw new Error('ENOENT');
};

beforeEach(resetHighest);

describe('readTemperature', () => {
	it('reads millidegrees as °C, to a tenth', () => {
		expect(readTemperature(reads('52634\n'))).toBe(52.6);
	});

	it('has none on a PC', () => {
		expect(readTemperature(missing)).toBeNull();
	});

	it('has none when the kernel gives nonsense', () => {
		expect(readTemperature(reads('?'))).toBeNull();
	});
});

describe('piTemperature', () => {
	it('keeps the highest seen since start', () => {
		record(71.2);
		expect(piTemperature(reads('55000'))).toEqual({ now: 55, highest: 71.2 });
	});

	it('counts the reading it shows', () => {
		record(50);
		expect(piTemperature(reads('62000'))).toEqual({ now: 62, highest: 62 });
	});

	it('is null on a PC', () => {
		expect(piTemperature(missing)).toBeNull();
	});
});

describe('warmth', () => {
	it.each([
		[45, 'fine'],
		[69.9, 'fine'],
		[70, 'warm'],
		[79.9, 'warm'],
		[80, 'hot'],
		[86, 'hot']
	] as const)('%s °C is %s', (celsius, expected) => {
		expect(warmth(celsius)).toBe(expected);
	});
});

describe('createTemperatureLog', () => {
	const MINUTE = 60_000;
	const start = Date.parse('2026-10-28T07:00:00Z');
	const at = (minutes: number) => start + minutes * MINUTE;

	it('has nothing to say before a reading', () => {
		expect(createTemperatureLog().lastHour(at(0))).toBeNull();
	});

	it('keeps the highest reading in the last hour', () => {
		const log = createTemperatureLog();
		log.record(65, at(0));
		log.record(74, at(10));
		log.record(60, at(20));
		expect(log.lastHour(at(30))).toMatchObject({ highest: 74 });
	});

	it('forgets readings older than an hour', () => {
		const log = createTemperatureLog();
		log.record(74, at(0));
		log.record(60, at(30));
		expect(log.lastHour(at(61))).toMatchObject({ highest: 60, warmSince: null, hotSince: null });
	});

	it('says since when it has been warm, and a dip below 70 °C within the hour does not clear it', () => {
		const log = createTemperatureLog();
		log.record(65, at(0));
		log.record(72, at(10));
		log.record(66, at(20));
		log.record(71, at(65));
		expect(log.lastHour(at(66))).toEqual({
			highest: 72,
			warmSince: new Date(at(10)).toISOString(),
			hotSince: null
		});
	});

	it('says since when it has been hot', () => {
		const log = createTemperatureLog();
		log.record(72, at(0));
		log.record(81, at(5));
		expect(log.lastHour(at(10))).toEqual({
			highest: 81,
			warmSince: new Date(at(0)).toISOString(),
			hotSince: new Date(at(5)).toISOString()
		});
	});

	it('starts again once the hour’s highest is below 70 °C', () => {
		const log = createTemperatureLog();
		log.record(72, at(0));
		log.record(60, at(30));
		expect(log.lastHour(at(61))?.warmSince).toBeNull();
		log.record(70, at(62));
		expect(log.lastHour(at(62))?.warmSince).toBe(new Date(at(62)).toISOString());
	});
});
