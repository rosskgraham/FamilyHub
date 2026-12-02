import { describe, expect, it } from 'vitest';
import { createSamplePhotos } from './sample.ts';

describe('the sample photos (AB#146)', () => {
	const now = new Date('2026-10-28T08:15:00Z');

	it('are drawings from the Hub itself, newest taken first, added by the sample Household', () => {
		const photos = createSamplePhotos().list(now);
		expect(photos).toHaveLength(18);
		expect(photos.every((p) => /^\/sample-photos\/\d\d\.jpg$/.test(p.src))).toBe(true);
		const taken = photos.map((p) => p.takenAt!);
		expect(taken).toEqual([...taken].sort().reverse());
		expect(new Set(photos.map((p) => p.addedBy))).toEqual(new Set(['ross', 'sam', 'maya', 'leo']));
	});

	it('are deleted and brought back in memory, and nothing else is', () => {
		const samples = createSamplePhotos();
		const [first] = samples.list(now);
		expect(samples.apply({ action: 'delete', id: first!.id })).toBe(200);
		expect(samples.list(now).map((p) => p.id)).not.toContain(first!.id);
		expect(samples.apply({ action: 'restore', id: first!.id })).toBe(200);
		expect(samples.list(now)[0]!.id).toBe(first!.id);
		expect(samples.apply({ action: 'delete', id: 'sample-99' })).toBe(404);
		expect(samples.apply({ action: 'delete', id: '../hub.db' })).toBe(404);
	});
});
