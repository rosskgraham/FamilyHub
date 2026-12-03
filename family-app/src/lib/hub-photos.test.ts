// The Hub's photos on the phone (AB#147, mockup boards AA to AF), against the backend's photos in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakePhotos, ids } from './fakes.ts';
import { addedLine, HubPhotos, photoDate, READ_URLS_LAST, UNDO_DELETE_FOR } from './hub-photos.svelte.ts';
import { SignedOut } from './synced.svelte.ts';

// Thursday 3 December 2026, mid-morning, on the phone's own clock.
const NOW = new Date(2026, 11, 3, 10, 0);

async function setUp(...taken: (string | null)[]) {
	const backend = new FakePhotos();
	taken.forEach((takenAt, n) => backend.elsewhere({ id: `p${n + 1}`, takenAt }));
	const onchange = vi.fn();
	const photos = new HubPhotos(backend, { onchange, newId: ids() });
	await photos.load();
	return { backend, photos, onchange };
}

const shownIds = (photos: HubPhotos) => photos.shown.map((photo) => photo.id);
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('the Hub’s photos (board AA)', () => {
	it('are shown newest taken first, as on the wall, with one with no date by when it was added', async () => {
		const { photos } = await setUp('2026-11-28T14:12:00', '2026-11-30T09:31:00', null, '2026-11-29T10:05:00');

		// p3 has no date: it was added "now" (3 December), so it's newest.
		expect(shownIds(photos)).toEqual(['p3', 'p2', 'p4', 'p1']);
		expect(photos.count).toBe(4);
		expect(photos.loaded).toBe(true);
		expect(photos.shown[0]!.url).toBe('https://blobs.example/photos/p3.jpg?sig=read-1');
	});

	it('takes in photos added and deleted elsewhere when a live update says so', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00', '2026-11-29T10:05:00');

		backend.elsewhere({ id: 'p3', takenAt: '2026-12-01T08:00:00' });
		backend.apply({ id: 'x1', type: 'delete', photo_id: 'p1' });
		await photos.heard(backend.seq);

		expect(shownIds(photos)).toEqual(['p3', 'p2']);
	});

	it('forgets a photo once it’s purged', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		backend.apply({ id: 'x1', type: 'delete', photo_id: 'p1' });
		backend.purge('p1');
		await photos.catchUp();

		expect(shownIds(photos)).toEqual([]);
		expect(photos.count).toBe(0);
	});
});

describe('who added it and when (board AC)', () => {
	const photo = { taken_at: '2026-11-29T18:40:00', added_at: '2026-11-30T09:00:00Z' };

	it('says "by you" for this phone’s Member, and no name for anyone else', () => {
		expect(addedLine({ ...photo, added_by: 'member-1' }, 'member-1', NOW)).toBe('Added by you · 3 days ago');
		expect(addedLine({ ...photo, added_by: 'member-2' }, 'member-1', NOW)).toBe('Added 3 days ago');
		expect(addedLine({ ...photo, added_by: 'hub' }, null, NOW)).toBe('Added 3 days ago');
	});

	it('says today, yesterday, days, weeks or months ago', () => {
		const at = (added_at: string) => addedLine({ added_by: 'member-1', added_at }, 'member-1', NOW);
		expect(at('2026-12-03T08:00:00Z')).toBe('Added by you · today');
		expect(at('2026-12-02T08:00:00Z')).toBe('Added by you · yesterday');
		expect(at('2026-11-20T08:00:00Z')).toBe('Added by you · 13 days ago');
		expect(at('2026-11-10T08:00:00Z')).toBe('Added by you · 3 weeks ago');
		expect(at('2026-08-01T08:00:00Z')).toBe('Added by you · 4 months ago');
	});

	it('dates it by the day it was taken, or added if it has none, with the year if it isn’t this one', () => {
		expect(photoDate(photo, NOW)).toBe('Sunday 29 November');
		expect(photoDate({ taken_at: null, added_at: '2026-11-30T09:00:00Z' }, NOW)).toBe('Monday 30 November');
		expect(photoDate({ taken_at: '2025-07-14T12:00:00', added_at: photo.added_at }, NOW)).toBe('Monday 14 July 2025');
	});

	it('knows this phone’s Member from GET /me', async () => {
		const { photos } = await setUp('2026-11-28T14:12:00');

		expect(photos.memberId).toBe('member-1');
	});
});

describe('Delete, with Undo (board AD)', () => {
	it('takes the photo off the page at once and sends the delete straight away', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00', '2026-11-29T10:05:00');

		photos.delete('p1');

		expect(shownIds(photos)).toEqual(['p2']);
		expect(photos.undoing).toBe('p1');
		await settle();
		expect(backend.sent).toEqual([[{ id: 'id-1', type: 'delete', photo_id: 'p1' }]]);
		expect(backend.photo('p1').deleted).toBe(true);
		expect(shownIds(photos)).toEqual(['p2']);
	});

	it('Undo within 8 seconds sends restore, and the photo comes back', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00', '2026-11-29T10:05:00');
		photos.delete('p1');
		await settle();

		await vi.advanceTimersByTimeAsync(UNDO_DELETE_FOR - 1_000);
		photos.undo();

		expect(shownIds(photos)).toEqual(['p2', 'p1']);
		expect(photos.undoing).toBeNull();
		await settle();
		expect(backend.sent.at(-1)).toEqual([{ id: 'id-2', type: 'restore', photo_id: 'p1' }]);
		expect(backend.photo('p1').deleted).toBe(false);
		expect(shownIds(photos)).toEqual(['p2', 'p1']);
	});

	it('Undo goes after 8 seconds', async () => {
		const { photos } = await setUp('2026-11-28T14:12:00');
		photos.delete('p1');

		await vi.advanceTimersByTimeAsync(UNDO_DELETE_FOR);

		expect(photos.undoing).toBeNull();
	});

	it('an Undo while the delete is on its way sends restore after it', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		let arrive = () => {};
		backend.holdNextSend = new Promise<void>((resolve) => (arrive = resolve));
		photos.delete('p1');
		await settle();

		photos.undo();
		arrive();
		await settle();

		expect(backend.sent.map((batch) => batch.map((op) => op.type))).toEqual([['delete'], ['restore']]);
		expect(backend.photo('p1').deleted).toBe(false);
		expect(shownIds(photos)).toEqual(['p1']);
	});
});

describe('with no signal (board AF)', () => {
	it('a delete hides the photo, waits, and is sent once when the signal’s back', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00', '2026-11-29T10:05:00');
		backend.failing = new TypeError('Failed to fetch');

		photos.delete('p1');
		await settle();

		expect(photos.reach).toBe('offline');
		expect(photos.waiting).toBe(1);
		expect(shownIds(photos)).toEqual(['p2']);
		backend.failing = null;
		await photos.visible();

		expect(photos.reach).toBe('ok');
		expect(photos.waiting).toBe(0);
		expect(backend.applied.size).toBe(1);
		expect(backend.photo('p1').deleted).toBe(true);
	});

	it('Undo before the delete was sent sends nothing', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		backend.failing = new TypeError('Failed to fetch');
		photos.delete('p1');
		await settle();

		photos.undo();
		backend.failing = null;
		await photos.visible();

		expect(photos.waiting).toBe(0);
		expect(backend.applied.size).toBe(0);
		expect(backend.photo('p1').deleted).toBe(false);
		expect(shownIds(photos)).toEqual(['p1']);
	});

	it('keeps what’s waiting for the phone to save, and sends it once the app opens again', async () => {
		const { backend, photos, onchange } = await setUp('2026-11-28T14:12:00');
		backend.failing = new TypeError('Failed to fetch');
		photos.delete('p1');
		await settle();
		expect(onchange).toHaveBeenCalled();
		const kept = photos.pending();
		photos.stop();

		backend.failing = null;
		const again = new HubPhotos(backend, { newId: ids() });
		again.restorePending(kept);
		await again.load();
		await again.refresh();

		expect(backend.applied.size).toBe(1);
		expect(backend.photo('p1').deleted).toBe(true);
		expect(shownIds(again)).toEqual([]);
	});

	it('photos already loaded stay', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		backend.failing = new TypeError('Failed to fetch');

		await photos.catchUp();

		expect(photos.reach).toBe('offline');
		expect(shownIds(photos)).toEqual(['p1']);
	});

	it('signing in again is asked for when the backend says so', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		backend.failing = new SignedOut();

		photos.delete('p1');
		await settle();

		expect(photos.reach).toBe('signed-out');
	});
});

describe('read URLs running out', () => {
	it('coming back after they’ve nearly run out loads every photo afresh, with new URLs', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');
		const first = photos.shown[0]!.url;

		vi.setSystemTime(NOW.getTime() + READ_URLS_LAST);
		await photos.visible();

		expect(backend.fromZero).toBe(2);
		expect(photos.shown[0]!.url).not.toBe(first);
	});

	it('coming back sooner only catches up', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00');

		vi.setSystemTime(NOW.getTime() + 10 * 60_000);
		await photos.visible();

		expect(backend.fromZero).toBe(1);
	});

	it('a delete waiting stays hidden across loading afresh', async () => {
		const { backend, photos } = await setUp('2026-11-28T14:12:00', '2026-11-29T10:05:00');
		backend.failSends = new TypeError('Failed to fetch');
		photos.delete('p1');
		await settle();

		vi.setSystemTime(NOW.getTime() + READ_URLS_LAST);
		await photos.visible();

		expect(shownIds(photos)).toEqual(['p2']);
	});
});
