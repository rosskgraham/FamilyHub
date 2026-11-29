import { describe, expect, it } from 'vitest';
import { createDropLog, isNetworkFailure } from './drops.ts';
import { SignInNeeded } from './google/errors.ts';
import { TimedOut } from './timed-fetch.ts';

const T0 = Date.parse('2026-10-28T07:00:00Z');
const S = 1000;
const MIN = 60 * S;
const at = (ms: number) => new Date(T0 + ms).toISOString();

// What undici throws when the network goes: "fetch failed", with the system's code underneath.
const fetchFailed = (code: string) =>
	new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ${code}`), { code }) });
const timedOut = () => new TimedOut(false, 10_000, new DOMException('timeout', 'TimeoutError'));

describe('isNetworkFailure', () => {
	it('counts a timeout, connected or not', () => {
		expect(isNetworkFailure(timedOut())).toBe(true);
		expect(isNetworkFailure(new TimedOut(true, 10_000, null))).toBe(true);
	});

	it('counts the network failing underneath a fetch', () => {
		for (const code of ['ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ENETUNREACH', 'UND_ERR_SOCKET'])
			expect(isNetworkFailure(fetchFailed(code)), code).toBe(true);
		expect(isNetworkFailure(new TypeError('fetch failed'))).toBe(true);
	});

	it('finds the network failure under a source’s own error', () => {
		expect(isNetworkFailure(new Error('Calendar failed', { cause: timedOut() }))).toBe(true);
	});

	it('doesn’t count an HTTP answer, a sign-in problem, or anything else', () => {
		expect(isNetworkFailure(new Error('Open-Meteo answered 503'))).toBe(false);
		expect(isNetworkFailure(new SignInNeeded())).toBe(false);
		expect(isNetworkFailure(new Error('The Nest didn’t say the temperature'))).toBe(false);
		expect(isNetworkFailure('offline')).toBe(false);
		expect(isNetworkFailure(null)).toBe(false);
	});
});

describe('createDropLog', () => {
	const failAll = (log: ReturnType<typeof createDropLog>, when: number, sources = ['Calendar', 'Weather', 'Nest']) =>
		sources.forEach((source, i) => log.failed(source, timedOut(), T0 + when + i * S));

	it('has nothing with no failures', () => {
		expect(createDropLog().recent(T0)).toBeNull();
	});

	it('counts 3 different sources failing on the network within 15 seconds as one drop, from the first', () => {
		const log = createDropLog();
		log.failed('Calendar', timedOut(), T0);
		log.failed('Weather', fetchFailed('ECONNRESET'), T0 + 6 * S);
		log.failed('Nest', timedOut(), T0 + 15 * S);
		expect(log.recent(T0 + 20 * S)).toEqual({ count: 1, since: at(0) });
	});

	it('counts a drop once, however many sources it hits, and however long it lasts', () => {
		const log = createDropLog();
		failAll(log, 0, ['Calendar', 'Weather', 'Nest', 'Octopus', 'Zappi', 'To-dos']);
		// Their retries, while it’s still down.
		failAll(log, 15 * S);
		failAll(log, 30 * S);
		expect(log.recent(T0 + MIN)!.count).toBe(1);
	});

	it('doesn’t count fewer than 3 sources, or one source failing again and again', () => {
		const log = createDropLog();
		log.failed('Calendar', timedOut(), T0);
		log.failed('Weather', timedOut(), T0 + S);
		log.failed('Weather', timedOut(), T0 + 2 * S);
		log.failed('Weather', timedOut(), T0 + 3 * S);
		expect(log.recent(T0 + 5 * S)).toBeNull();
	});

	it('doesn’t count failures further apart than 15 seconds', () => {
		const log = createDropLog();
		log.failed('Calendar', timedOut(), T0);
		log.failed('Weather', timedOut(), T0 + 10 * S);
		log.failed('Nest', timedOut(), T0 + 26 * S);
		expect(log.recent(T0 + 30 * S)).toBeNull();
	});

	it('doesn’t count HTTP errors or sign-in errors', () => {
		const log = createDropLog();
		log.failed('Calendar', new SignInNeeded(), T0);
		log.failed('Weather', new Error('Open-Meteo answered 503'), T0 + S);
		log.failed('Nest', timedOut(), T0 + 2 * S);
		log.failed('Octopus', timedOut(), T0 + 3 * S);
		expect(log.recent(T0 + 5 * S)).toBeNull();
	});

	it('counts the drops in a run, each within an hour of the last, from the run’s first', () => {
		const log = createDropLog();
		failAll(log, 0);
		failAll(log, 50 * MIN);
		failAll(log, 100 * MIN);
		expect(log.recent(T0 + 105 * MIN)).toEqual({ count: 3, since: at(0) });
	});

	it('starts a new run after an hour without a drop', () => {
		const log = createDropLog();
		failAll(log, 0);
		failAll(log, 20 * MIN);
		failAll(log, 90 * MIN);
		expect(log.recent(T0 + 95 * MIN)).toEqual({ count: 1, since: at(90 * MIN) });
	});

	it('forgets the run an hour after the last drop', () => {
		const log = createDropLog();
		failAll(log, 0);
		failAll(log, 20 * MIN);
		expect(log.recent(T0 + 80 * MIN - 1)).toMatchObject({ count: 2 });
		expect(log.recent(T0 + 80 * MIN + 2 * S)).toBeNull();
	});
});
