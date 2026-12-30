import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	unknownCar,
	type CarChargingState,
	type CarClimateState,
	type CarReading,
	type ClimateCommand
} from '#lib/car.ts';
import { ASKING_MS, createClimateControl, FAILED_SHOWS_MS, FAST_MS } from './climate.ts';
import { CommandFailed } from './skoda.ts';

const MINUTE = 60_000;

/** A car unplugged at `percent`, with its climate in `state`. */
const car = (
	state: CarClimateState,
	percent: number | null = 53,
	plug: CarChargingState = 'unplugged'
): CarReading => ({
	...unknownCar,
	charging: { ...unknownCar.charging, state: plug, percent },
	climate: { ...unknownCar.climate, state }
});

// AB#220.
describe('createClimateControl', () => {
	let reading: CarReading;
	let sent: ClimateCommand[];
	let reads: number;
	let failWith: Error | null;
	// What the car reports from the next read on, once it's taken a command.
	let reports: CarClimateState | null;
	let control: ReturnType<typeof createClimateControl>;

	beforeEach(() => {
		vi.useFakeTimers({ now: Date.parse('2026-10-28T08:15:00Z') });
		vi.spyOn(console, 'info').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		reading = car('off');
		sent = [];
		reads = 0;
		failWith = null;
		reports = null;
		control = createClimateControl({
			send: async (command) => {
				sent.push(command);
				if (failWith) throw failWith;
			},
			read: async () => {
				reads++;
				if (reports) reading = { ...reading, climate: { ...reading.climate, state: reports } };
				control.observe(reading);
			},
			latest: () => reading,
			clock: Date.now
		});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('sends one start, and reads the car every 30 seconds until it reports heating', async () => {
		expect(await control.command('start')).toEqual({
			kind: 'asked',
			ask: { kind: 'asking', command: 'start', since: '2026-10-28T08:15:00.000Z' }
		});
		expect(sent).toEqual(['start']);
		await vi.advanceTimersByTimeAsync(FAST_MS - 1);
		expect(reads).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(reads).toBe(1);
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(reads).toBe(2);
		expect(control.ask()).toMatchObject({ kind: 'asking' });
		reports = 'heating';
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(reads).toBe(3);
		expect(control.ask()).toBeNull();
		// Back to the usual reading, which isn't this.
		await vi.advanceTimersByTimeAsync(60 * MINUTE);
		expect(reads).toBe(3);
		expect(sent).toEqual(['start']);
		expect(FAST_MS).toBe(30_000);
	});

	it('takes cooling for a start too, as a warm day’s 21° is', async () => {
		await control.command('start');
		reports = 'cooling';
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(control.ask()).toBeNull();
	});

	it('says it didn’t start after 5 minutes without the car reporting it, having read it 10 times', async () => {
		await control.command('start');
		await vi.advanceTimersByTimeAsync(ASKING_MS - 1);
		expect(control.ask()).toMatchObject({ kind: 'asking' });
		await vi.advanceTimersByTimeAsync(1);
		expect(reads).toBe(10);
		expect(control.ask()).toEqual({
			kind: 'failed',
			command: 'start',
			why: 'silent',
			at: '2026-10-28T08:20:00.000Z'
		});
		await vi.advanceTimersByTimeAsync(60 * MINUTE);
		expect(reads).toBe(10);
		expect(sent).toEqual(['start']);
		expect(ASKING_MS).toBe(5 * MINUTE);
	});

	it('stops, and waits for the car to report it’s off', async () => {
		reading = car('heating');
		await control.command('stop');
		expect(sent).toEqual(['stop']);
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(control.ask()).toMatchObject({ kind: 'asking', command: 'stop' });
		reports = 'off';
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(control.ask()).toBeNull();
	});

	it('reads the car quickly at most 10 times an hour, however many times it’s asked', async () => {
		for (let i = 0; i < 3; i++) {
			await control.command(i % 2 ? 'stop' : 'start');
			await vi.advanceTimersByTimeAsync(ASKING_MS);
		}
		expect(sent).toEqual(['start', 'stop', 'start']);
		expect(reads).toBe(10);
		expect(control.ask()).toMatchObject({ kind: 'failed', why: 'silent' });
		// An hour after the first, there are quick reads to spare again.
		await vi.advanceTimersByTimeAsync(60 * MINUTE - 3 * ASKING_MS);
		await control.command('start');
		await vi.advanceTimersByTimeAsync(FAST_MS);
		expect(reads).toBe(11);
	});

	it.each([
		['a refusal', new CommandFailed('Škoda answered 409', 'refused'), 'refused'],
		['a 429', new CommandFailed('Škoda answered 429', 'busy'), 'busy'],
		['a 5xx', new CommandFailed('Škoda answered 503', 'unreachable'), 'unreachable'],
		['no answer', new CommandFailed('Timed out after 10 s', 'unreachable'), 'unreachable'],
		['anything else', new Error('odd'), 'unreachable']
	] as const)('says it didn’t start after %s, and never sends it again by itself', async (_, error, why) => {
		failWith = error;
		expect(await control.command('start')).toEqual({
			kind: 'asked',
			ask: { kind: 'failed', command: 'start', why, at: '2026-10-28T08:15:00.000Z' }
		});
		await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE);
		expect(sent).toEqual(['start']);
		expect(reads).toBe(0);
		expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
	});

	it('shows a failure for 15 minutes, or until someone asks again', async () => {
		failWith = new CommandFailed('Škoda answered 503', 'unreachable');
		await control.command('start');
		await vi.advanceTimersByTimeAsync(FAILED_SHOWS_MS - 1);
		expect(control.ask()).toMatchObject({ kind: 'failed' });
		await vi.advanceTimersByTimeAsync(1);
		expect(control.ask()).toBeNull();
		await control.command('start');
		failWith = null;
		await control.command('start');
		expect(control.ask()).toMatchObject({ kind: 'asking' });
		expect(sent).toEqual(['start', 'start', 'start']);
	});

	it('sends a second command only once the first has been answered', async () => {
		let answer: () => void = () => {};
		const slow = createClimateControl({
			send: (command) => {
				sent.push(command);
				return new Promise((resolve) => (answer = resolve));
			},
			read: async () => {},
			latest: () => car('heating'),
			clock: Date.now
		});
		const first = slow.command('stop');
		const second = slow.command('start');
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toEqual(['stop']);
		expect(slow.ask()).toMatchObject({ kind: 'asking', command: 'stop' });
		answer();
		await first;
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toEqual(['stop', 'start']);
		answer();
		await second;
	});

	it('doesn’t send the same command again while it waits for the car', async () => {
		await control.command('start');
		expect(await control.command('start')).toMatchObject({ kind: 'asked', ask: { kind: 'asking' } });
		expect(sent).toEqual(['start']);
	});

	it('refuses a start under 20% off the battery, or with the plug or battery not known, and sends nothing', async () => {
		for (const [low, why] of [
			[car('off', 19), 'low'],
			[car('off', null), 'unknown'],
			[{ ...car('off'), charging: { ...unknownCar.charging, percent: 80 } }, 'unknown'],
			[unknownCar, 'unknown']
		] as const) {
			reading = low;
			expect(await control.command('start')).toEqual({ kind: 'not-allowed', why });
		}
		expect(sent).toEqual([]);
		expect(control.ask()).toBeNull();
	});

	it('starts at 20%, and plugged in at any level', async () => {
		for (const ok of [car('off', 20), car('off', 3, 'plugged'), car('off', null, 'charging')]) {
			reading = ok;
			await control.command('stop');
			await control.command('start');
		}
		expect(sent.filter((c) => c === 'start')).toHaveLength(3);
	});

	it('lets a stop through whatever the battery', async () => {
		reading = car('heating', 5);
		await control.command('stop');
		expect(sent).toEqual(['stop']);
	});
});
