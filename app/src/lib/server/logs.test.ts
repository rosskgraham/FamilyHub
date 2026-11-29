import { describe, expect, it } from 'vitest';
import { howLong, whyFailed } from './logs.ts';

describe('whyFailed', () => {
	it('gives the message, and the cause underneath with its code, as undici’s fetch has', () => {
		const cause = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
		expect(whyFailed(new TypeError('fetch failed', { cause }))).toBe(
			'fetch failed (cause: ECONNRESET read ECONNRESET)'
		);
	});

	it('follows causes down, and gives each of a connection’s tries', () => {
		const tries = new AggregateError(
			[
				Object.assign(new Error('connect ETIMEDOUT 192.0.2.1:443'), { code: 'ETIMEDOUT' }),
				Object.assign(new Error('connect ENETUNREACH 2001:db8::1:443'), { code: 'ENETUNREACH' })
			],
			''
		);
		const wrapped = new Error('Nest request failed', { cause: new TypeError('fetch failed', { cause: tries }) });
		expect(whyFailed(wrapped)).toBe(
			'Nest request failed (cause: fetch failed) (cause: ETIMEDOUT connect ETIMEDOUT 192.0.2.1:443; ENETUNREACH connect ENETUNREACH 2001:db8::1:443)'
		);
	});

	it('keeps only the origin of an address in a cause, never its path or query', () => {
		const cause = new Error('bad request to https://example.com/v1/enterprises/project-id/devices?access_token=secret');
		const line = whyFailed(new Error('failed', { cause }));
		expect(line).toBe('failed (cause: bad request to https://example.com/…)');
		expect(line).not.toMatch(/project-id|secret/);
	});

	it('says what something thrown that isn’t an Error was', () => {
		expect(whyFailed('offline')).toBe('offline');
	});
});

describe('howLong', () => {
	it('gives seconds under a minute, minutes under an hour, then hours and minutes', () => {
		expect(howLong(40_000)).toBe('40 s');
		expect(howLong(21 * 60_000 + 20_000)).toBe('21 min');
		expect(howLong(125 * 60_000)).toBe('2 h 5 min');
	});
});
