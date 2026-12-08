import { describe, expect, it } from 'vitest';
import { latest, reloadsForRelease, returnsToToday } from './idle.ts';

describe('returnsToToday', () => {
	const touched = new Date('2026-10-28T08:15:00Z');
	const after = (seconds: number) => new Date(touched.getTime() + seconds * 1000);

	it('goes back two minutes after the last touch, not before', () => {
		expect(returnsToToday('/week', after(119), touched)).toBe(false);
		expect(returnsToToday('/week', after(120), touched)).toBe(true);
	});

	it('goes back from the Day view too, now it is opened from the Today and Week views', () => {
		expect(returnsToToday('/day', after(119), touched)).toBe(false);
		expect(returnsToToday('/day', after(120), touched)).toBe(true);
	});

	it('stays put on the Today view and while signing in to Google', () => {
		expect(returnsToToday('/', after(600), touched)).toBe(false);
		expect(returnsToToday('/auth/google/callback', after(600), touched)).toBe(false);
	});

	it('leaves a slideshow playing however long it is untouched, until Sleep starts (AB#146)', () => {
		expect(returnsToToday('/photos/slideshow', after(3600), touched)).toBe(false);
		expect(returnsToToday('/photos/slideshow', after(3600), touched, true)).toBe(true);
		// The Photos tab and one photo go back as every view does.
		expect(returnsToToday('/photos', after(120), touched)).toBe(true);
	});
});

describe('a pinned photo (AB#166)', () => {
	const touched = new Date('2026-10-28T08:15:00Z');
	const later = new Date(touched.getTime() + 3600_000);

	it('stays up however long it is untouched, even in Sleep hours', () => {
		expect(returnsToToday('/photos', later, touched, false, true)).toBe(false);
		expect(returnsToToday('/photos', later, touched, true, true)).toBe(false);
		expect(returnsToToday('/photos', later, touched, false, false)).toBe(true);
	});
});

describe('reloadsForRelease', () => {
	const touched = new Date('2026-10-28T08:15:00Z');
	const after = (seconds: number) => new Date(touched.getTime() + seconds * 1000);

	it('reloads for a new release once the Hub has been left alone for two minutes', () => {
		expect(reloadsForRelease(true, '/', after(119), touched)).toBe(false);
		expect(reloadsForRelease(true, '/', after(120), touched)).toBe(true);
		expect(reloadsForRelease(true, '/energy', after(120), touched)).toBe(true);
	});

	it("doesn't reload without a new release, or while signing in to Google", () => {
		expect(reloadsForRelease(false, '/', after(600), touched)).toBe(false);
		expect(reloadsForRelease(true, '/auth/google/callback', after(600), touched)).toBe(false);
	});

	it("doesn't reload while a timer rings, so it isn't cut off (AB#152)", () => {
		expect(reloadsForRelease(true, '/', after(600), touched, true)).toBe(false);
		expect(reloadsForRelease(true, '/', after(600), touched, false)).toBe(true);
	});

	it("doesn't reload during an Alexa conversation (AB#164)", () => {
		expect(reloadsForRelease(true, '/shopping', after(600), touched, false, true)).toBe(false);
		expect(reloadsForRelease(true, '/shopping', after(600), touched, false, false)).toBe(true);
	});
});

describe('returnsToToday after a conversation (AB#164)', () => {
	// The layout counts a started message, and a Shopping change heard during the conversation, as activity, so the
	// idle return counts from the latest of them and the last touch.
	const touched = new Date('2026-10-28T08:00:00Z');
	const heard = new Date('2026-10-28T08:15:00Z');
	const after = (seconds: number) => new Date(heard.getTime() + seconds * 1000);

	it('waits two minutes from the last thing heard, even if the wall was last touched long ago', () => {
		const last = latest(touched, heard)!;
		expect(returnsToToday('/shopping', after(119), last)).toBe(false);
		expect(returnsToToday('/shopping', after(120), last)).toBe(true);
		expect(latest(null, null)).toBeNull();
	});
});
