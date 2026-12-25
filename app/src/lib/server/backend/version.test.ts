import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackendClient } from './auth.ts';

vi.mock('#lib/build.ts', () => ({ build: { release: false, version: '1766671200000' } }));
vi.mock('./index.ts', () => ({ backend: () => null }));

const { startVersionReport } = await import('./version.ts');

const RELEASE = { release: true, version: '2026.11.20.73' };
const HOUR_MS = 60 * 60_000;

const answering = (answer: () => Promise<unknown>) => {
	const request = vi.fn(answer);
	return { request, api: { request: request as BackendClient['request'] } };
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('startVersionReport', () => {
	it('sends a release’s version to the backend once', async () => {
		const { request, api } = answering(async () => undefined);
		await startVersionReport(api, RELEASE);
		await vi.advanceTimersByTimeAsync(HOUR_MS);
		expect(request.mock.calls).toEqual([['PUT', '/hub/version', { version: '2026.11.20.73' }]]);
	});

	it('sends nothing from a development build', async () => {
		const { request, api } = answering(async () => undefined);
		await startVersionReport(api);
		await vi.advanceTimersByTimeAsync(HOUR_MS);
		expect(request).not.toHaveBeenCalled();
	});

	it('does nothing without the backend’s settings', async () => {
		const error = vi.spyOn(console, 'error');
		await startVersionReport(undefined, RELEASE);
		expect(vi.getTimerCount()).toBe(0);
		expect(error).not.toHaveBeenCalled();
	});

	it('logs a failure, carries on, and tries again until it succeeds', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		let failures = 2;
		const { request, api } = answering(async () => {
			if (failures-- > 0) throw new Error('fetch failed');
		});
		await startVersionReport(api, RELEASE);
		expect(error).toHaveBeenCalledWith('Couldn’t tell the backend the Hub’s version:', 'fetch failed');
		await vi.advanceTimersByTimeAsync(HOUR_MS);
		expect(request).toHaveBeenCalledTimes(3);
		expect(error).toHaveBeenCalledTimes(2);
	});
});
