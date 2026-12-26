import { describe, expect, it } from 'vitest';
import { versionLabel, versionName } from './version.ts';

const COMMIT = '2b82687c0ffee0123456789abcdef0123456789a';

describe('the version', () => {
	it('is worded as when it was built and the short commit', () => {
		expect(versionLabel(versionName(new Date('2026-12-02T06:45:12.345Z'), COMMIT))).toBe(
			'Version 2 Dec 06:45 · 2b82687'
		);
	});

	it('is in UK time, summer time included', () => {
		expect(versionLabel(versionName(new Date('2026-06-30T23:30:00Z'), COMMIT))).toBe('Version 1 Jul 00:30 · 2b82687');
	});

	it('says Development build with no commit', () => {
		expect(versionLabel(versionName(new Date('2026-12-02T06:45:12.345Z')))).toBe('Development build');
		expect(versionLabel(versionName(new Date('2026-12-02T06:45:12.345Z'), ''))).toBe('Development build');
	});

	it('differs between two builds of one commit', () => {
		expect(versionName(new Date('2026-12-02T06:45:12.345Z'), COMMIT)).not.toBe(
			versionName(new Date('2026-12-02T06:45:12.346Z'), COMMIT)
		);
	});
});
