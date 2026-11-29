// The Pi's CPU temperature, for Settings, to see whether the Pi needs a fan. Read from the kernel, which the Hub's
// sandbox still allows; `vcgencmd`, which also says whether the Pi has throttled, needs devices the sandbox hides.
import { HUB_THERMAL_ZONE } from '$app/env/private';
import { HOT_C, WARM_C } from '#lib/pi-temperature.ts';
import { readFileSync } from 'node:fs';

const THERMAL_ZONE = HUB_THERMAL_ZONE ?? '/sys/class/thermal/thermal_zone0/temp';
const SAMPLE_MS = 60_000;

export interface PiTemperature {
	/** °C, now. */
	now: number;
	/** °C, the highest seen since the Hub started, checked every minute. */
	highest: number;
}

/** The temperature in °C, or null where there isn't one to read, such as on a PC. */
export function readTemperature(read: (path: string) => string = (p) => readFileSync(p, 'utf8')): number | null {
	try {
		const milli = Number.parseInt(read(THERMAL_ZONE).trim(), 10);
		return Number.isFinite(milli) ? Math.round(milli / 100) / 10 : null;
	} catch {
		return null;
	}
}

const HOUR_MS = 60 * 60_000;

/** The last hour's highest, and since when it has been warm or hot, as ISO instants, or null if it isn't. */
export interface LastHour {
	highest: number;
	warmSince: string | null;
	hotSince: string | null;
}

/**
 * The readings of the last hour, for Needs attention (AB#71): the highest of them, so a dip for a minute doesn't clear
 * the item and bring it back, and since when that highest has been warm or hot.
 */
export function createTemperatureLog() {
	let readings: { celsius: number; at: number }[] = [];
	let warmSince: number | null = null;
	let hotSince: number | null = null;

	function forget(now: number) {
		readings = readings.filter((r) => now - r.at < HOUR_MS);
		if (!readings.some((r) => r.celsius >= WARM_C)) warmSince = null;
		if (!readings.some((r) => r.celsius >= HOT_C)) hotSince = null;
	}

	return {
		record(celsius: number, at: number): void {
			forget(at);
			readings.push({ celsius, at });
			if (celsius >= WARM_C) warmSince ??= at;
			if (celsius >= HOT_C) hotSince ??= at;
		},
		lastHour(now: number): LastHour | null {
			forget(now);
			if (readings.length === 0) return null;
			const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
			return {
				highest: Math.max(...readings.map((r) => r.celsius)),
				warmSince: iso(warmSince),
				hotSince: iso(hotSince)
			};
		}
	};
}

let highest: number | null = null;
let log = createTemperatureLog();

/** Remembers a reading: the highest yet, and in the last hour's. */
export function record(celsius: number | null, at: number = Date.now()): void {
	if (celsius === null) return;
	if (highest === null || celsius > highest) highest = celsius;
	log.record(celsius, at);
}

/** The last hour's highest, checked every minute, or null on a machine with no temperature to read. */
export function temperatureLastHour(now: number = Date.now()): LastHour | null {
	return log.lastHour(now);
}

/** Now and the highest since start, or null on a machine with no temperature to read. */
export function piTemperature(read?: (path: string) => string): PiTemperature | null {
	const now = readTemperature(read);
	if (now === null) return null;
	record(now);
	return { now, highest: highest ?? now };
}

/** For tests. */
export function resetHighest(): void {
	highest = null;
	log = createTemperatureLog();
}

/** Checks every minute, so the highest includes the hot spells nobody had Settings open for. */
export function startTemperatureWatch(): void {
	const first = readTemperature();
	if (first === null) return;
	record(first);
	// Never what keeps the Hub running, so it can stop when it's told to, such as for a new release.
	const timer = setInterval(() => record(readTemperature()), SAMPLE_MS).unref();
	process.once('sveltekit:shutdown', () => clearInterval(timer));
}
