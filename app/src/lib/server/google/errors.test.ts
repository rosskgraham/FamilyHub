import { describe, expect, it } from 'vitest';
import { forLogs, GoogleRefused, googleError, SignInNeeded, signInWatch } from './errors.ts';

/** Google's error body, as its older APIs such as Tasks and Calendar send it. */
const legacy = (code: number, reason: string, status = 'PERMISSION_DENIED') => ({
	error: { code, message: reason, errors: [{ reason, domain: 'usageLimits' }], status }
});
/** Google's error body as its newer APIs send it. */
const modern = (code: number, status: string, reason: string) => ({
	error: { code, message: reason, status, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] }
});

describe('googleError', () => {
	it.each([
		['too many requests', 429, {}],
		['a timeout', 408, {}],
		['a server error', 500, {}],
		['Google being down', 503, 'not JSON'],
		['a rate limit sent as 403', 403, legacy(403, 'rateLimitExceeded')],
		['a per-user rate limit sent as 403', 403, legacy(403, 'userRateLimitExceeded')],
		['a used-up quota sent as 403', 403, legacy(403, 'quotaExceeded')],
		['a used-up quota, newer style', 403, modern(403, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED')],
		['a rate limit, newer style', 429, modern(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED')]
	])('says to try again later after %s, so nothing waiting is dropped', (_, status, body) => {
		const e = googleError(status, body, 'Google API request failed');
		expect(e).not.toBeInstanceOf(GoogleRefused);
		expect(e).not.toBeInstanceOf(SignInNeeded);
		expect(e.message).toBe(`Google API request failed: ${status}`);
	});

	it.each([
		['the sign-in missing a permission', legacy(403, 'insufficientPermissions')],
		[
			'the sign-in missing a permission, newer style',
			modern(403, 'PERMISSION_DENIED', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')
		]
	])('asks for a fresh sign-in after %s', (_, body) => {
		expect(googleError(403, body, 'Google API request failed')).toBeInstanceOf(SignInNeeded);
	});

	it('asks for a fresh sign-in when Google still won’t take the sign-in after a new access token', () => {
		expect(googleError(401, legacy(401, 'authError', 'UNAUTHENTICATED'), 'Google API request failed')).toBeInstanceOf(
			SignInNeeded
		);
	});

	it.each([
		['an item that’s gone', 404, legacy(404, 'notFound', 'NOT_FOUND')],
		['an item deleted for good', 410, {}],
		['a request Google can’t make sense of', 400, legacy(400, 'invalid', 'INVALID_ARGUMENT')],
		['being forbidden, for no reason it gives', 403, legacy(403, 'forbidden')]
	])('says Google turned it down after %s, as trying again won’t help', (_, status, body) => {
		const e = googleError(status, body, 'Google API request failed');
		expect(e).toBeInstanceOf(GoogleRefused);
		expect((e as GoogleRefused).status).toBe(status);
	});
});

describe('forLogs', () => {
	it('leaves out calendar ids, which are usually email addresses, and the query', () => {
		expect(forLogs('https://www.googleapis.com/calendar/v3/calendars/someone%40gmail.com/events?timeMin=x')).toBe(
			'https://www.googleapis.com/calendar/v3/calendars/…/events'
		);
		expect(forLogs('https://www.googleapis.com/calendar/v3/calendars/abc123@group.calendar.google.com/events')).toBe(
			'https://www.googleapis.com/calendar/v3/calendars/…/events'
		);
	});

	it('leaves out the Nest’s Device Access project and device ids', () => {
		const project = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
		expect(forLogs(`https://smartdevicemanagement.googleapis.com/v1/enterprises/${project}/devices`)).toBe(
			'https://smartdevicemanagement.googleapis.com/v1/enterprises/…/devices'
		);
		expect(
			forLogs(`https://smartdevicemanagement.googleapis.com/v1/enterprises/${project}/devices/AVPHwEu:executeCommand`)
		).toBe('https://smartdevicemanagement.googleapis.com/v1/enterprises/…/devices/…');
	});

	it('keeps addresses with nothing personal in them', () => {
		expect(forLogs('https://www.googleapis.com/calendar/v3/users/me/calendarList')).toBe(
			'https://www.googleapis.com/calendar/v3/users/me/calendarList'
		);
	});
});

describe('signInWatch', () => {
	let now = Date.parse('2026-10-27T21:14:00Z');
	const clock = () => now;

	it('says nothing until Google ends the sign-in', () => {
		const watch = signInWatch(clock);
		watch.failed(new Error('offline'));
		expect(watch.since()).toBeNull();
	});

	it('remembers when Google first said so, until a request works', () => {
		const watch = signInWatch(clock);
		watch.failed(new SignInNeeded());
		now += 60_000;
		watch.failed(new SignInNeeded());
		expect(watch.since()).toBe('2026-10-27T21:14:00.000Z');
		watch.worked();
		expect(watch.since()).toBeNull();
	});
});
