import { describe, expect, it } from 'vitest';
import { sampleHousehold } from './household.ts';
import {
	addedLine,
	currentSlide,
	nextSlide,
	photoDate,
	SLIDE_MS,
	startSlideshow,
	type Slideshow
} from './photos.ts';

// A repeatable "random", so a shuffle can be checked: a simple linear congruential generator.
function seeded(seed: number) {
	let s = seed;
	return () => {
		s = (s * 1664525 + 1013904223) % 2 ** 32;
		return s / 2 ** 32;
	};
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** The next `count` photos the slideshow shows, starting with the one it's on. */
function play(show: Slideshow, all: string[], count: number, random: () => number): string[] {
	const seen: string[] = [];
	for (let i = 0; i < count; i++) {
		seen.push(currentSlide(show)!);
		show = nextSlide(show, all, random);
	}
	return seen;
}

describe('the slideshow (AB#146)', () => {
	it('shows every photo once, shuffled, before any repeats, round after round', () => {
		const all = ids(12);
		const random = seeded(1);
		const seen = play(startSlideshow(all, null, random), all, 36, random);
		for (const round of [seen.slice(0, 12), seen.slice(12, 24), seen.slice(24, 36)]) {
			expect([...round].sort()).toEqual([...all].sort());
		}
		// Shuffled, not the list's order, and a different order each round.
		expect(seen.slice(0, 12)).not.toEqual(all);
		expect(seen.slice(12, 24)).not.toEqual(seen.slice(0, 12));
	});

	it('never shows the same photo twice running, even from one round to the next', () => {
		const all = ids(3);
		const random = seeded(7);
		const seen = play(startSlideshow(all, null, random), all, 60, random);
		for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
	});

	it('starts from the photo it was asked to, then shows the rest', () => {
		const all = ids(8);
		const random = seeded(3);
		const show = startSlideshow(all, 'p5', random);
		expect(currentSlide(show)).toBe('p5');
		expect([...play(show, all, 8, random)].sort()).toEqual([...all].sort());
	});

	it('skips a photo deleted meanwhile, and takes in one added at the next round', () => {
		const random = seeded(5);
		let all = ids(4);
		let show = startSlideshow(all, 'p1', random);
		const upcoming = show.order.slice(1);
		all = all.filter((id) => id !== upcoming[0]);
		show = nextSlide(show, all, random);
		expect(currentSlide(show)).toBe(upcoming[1]);

		all = [...all, 'p9'];
		const rest = play(show, all, 2 + all.length, random);
		expect(rest).toContain('p9');
		expect(rest).not.toContain(upcoming[0]);
	});

	it('has nothing to show with no photos, and keeps one photo on its own', () => {
		expect(currentSlide(startSlideshow([], null))).toBeUndefined();
		const one = startSlideshow(['p1'], null);
		expect(currentSlide(nextSlide(one, ['p1']))).toBe('p1');
		expect(currentSlide(nextSlide(one, []))).toBeUndefined();
	});

	it('changes about every 10 seconds', () => {
		expect(SLIDE_MS).toBe(10_000);
	});
});

describe('what the wall says about a photo (AB#146)', () => {
	const now = new Date('2026-11-17T09:00:00Z');

	it('gives the day it was taken, or added if it has no date, with the year only if it isn’t this one', () => {
		expect(photoDate({ takenAt: '2026-11-14T15:20:00', addedAt: '2026-11-15T10:00:00Z' }, now)).toBe(
			'Saturday 14 November'
		);
		expect(photoDate({ takenAt: null, addedAt: '2026-11-15T10:00:00Z' }, now)).toBe('Sunday 15 November');
		expect(photoDate({ takenAt: '2024-07-02T11:00:00', addedAt: '2026-11-15T10:00:00Z' }, now)).toBe(
			'Tuesday 2 July 2024'
		);
	});

	it('says who added it and when', () => {
		const owners = sampleHousehold;
		const at = (iso: string, by = 'maya') => addedLine({ addedBy: by, addedAt: iso }, owners, now);
		expect(at('2026-11-17T08:00:00Z')).toBe('Added by Maya · today');
		expect(at('2026-11-16T20:00:00Z')).toBe('Added by Maya · yesterday');
		expect(at('2026-11-14T10:00:00Z')).toBe('Added by Maya · 3 days ago');
		expect(at('2026-10-20T10:00:00Z')).toBe('Added by Maya · 4 weeks ago');
		// Someone no longer in the Household.
		expect(at('2026-11-14T10:00:00Z', 'gone')).toBe('Added 3 days ago');
	});
});
