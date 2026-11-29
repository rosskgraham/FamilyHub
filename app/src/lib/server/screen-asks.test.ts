import { describe, expect, it } from 'vitest';
import { createScreenWatch, STALL_MS } from './screen-asks.ts';

const MINUTE = 60_000;

function watching() {
	let now = Date.parse('2026-11-24T18:00:00Z');
	const lines: string[] = [];
	const watch = createScreenWatch({ clock: () => now, log: (line) => lines.push(line) });
	return {
		watch,
		lines,
		/** Moves the clock on, checking every 15 seconds, as the Hub's timer does. */
		pass(ms: number) {
			for (let gone = 0; gone < ms; gone += 15_000) {
				now += Math.min(15_000, ms - gone);
				watch.check();
			}
		}
	};
}

describe('the screen watch', () => {
	it('logs nothing while the screen asks every minute', () => {
		const { watch, lines, pass } = watching();
		for (let i = 0; i < 60; i++) {
			pass(MINUTE);
			watch.asked();
		}
		expect(lines).toEqual([]);
	});

	it('logs one line once the screen hasn’t asked for over 3 minutes, and one with the gap when it asks again', () => {
		const { watch, lines, pass } = watching();
		pass(MINUTE);
		watch.asked();
		pass(MINUTE);
		watch.asked();
		expect(lines).toEqual([]);

		pass(STALL_MS);
		expect(lines).toEqual([]);
		pass(15_000);
		expect(lines).toEqual(['The screen hasn’t asked the Hub for data since 2026-11-24T18:02:00.000Z']);
		pass(17 * MINUTE);
		watch.asked();
		expect(lines).toEqual([
			'The screen hasn’t asked the Hub for data since 2026-11-24T18:02:00.000Z',
			'The screen asked again after 20 min'
		]);
	});

	it('counts from when the Hub started, so a screen that never asks after a restart is caught', () => {
		const { watch, lines, pass } = watching();
		pass(5 * MINUTE);
		watch.asked();
		expect(lines).toEqual([
			'The screen hasn’t asked the Hub for data since the Hub started, at 2026-11-24T18:00:00.000Z',
			'The screen first asked 5 min after the Hub started'
		]);
	});

	it('says nothing about the first ask when it comes in time', () => {
		const { watch, lines, pass } = watching();
		pass(MINUTE);
		watch.asked();
		expect(lines).toEqual([]);
	});

	it('logs only times and lengths, nothing about who or what', () => {
		const { watch, lines, pass } = watching();
		pass(10 * MINUTE);
		watch.asked();
		for (const line of lines) expect(line).toMatch(/^The screen [\w ’,]+(\d{4}-[\d:T.-]+Z|\d+ min)[\w ]*$/);
	});
});
