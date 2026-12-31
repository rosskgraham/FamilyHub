// The Photos page (AB#144, mockup boards T to Z), rendered as the server would, with made-up rows.
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { memoryQueue } from './photo-store.ts';
import Photos from './Photos.svelte';
import { PhotoUploads, type PhotoApi, type Row } from './photos.svelte.ts';
import Tabs from './Tabs.svelte';

const text = (html: string) =>
	html
		.replace(/<!--.*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
const noop = () => {};
const api = {} as PhotoApi;
const signedIn = { firstName: 'Ross', initial: 'R', onsignout: noop, onsignin: noop, onpick: noop };

function page(rows: Partial<Row>[], fields: Partial<PhotoUploads> = {}): string {
	const uploads = new PhotoUploads(api, memoryQueue());
	uploads.rows = rows.map((row, i) => ({
		key: `r${i}`,
		state: 'added',
		takenAt: '2026-11-28T14:12:00',
		thumb: 'blob:thumb',
		label: '',
		progress: 0,
		reason: '',
		photoId: `p${i}`,
		...row
	}));
	Object.assign(uploads, fields);
	return render(Photos, { props: { uploads, ...signedIn } }).body;
}

describe('the Photos page', () => {
	it('is the third tab', () => {
		const body = render(Tabs, { props: { tab: 'photos' } }).body;

		expect(text(body)).toBe('Shopping To-dos Photos Running');
		expect(body).toMatch(/aria-current="page"[^>]*>.*Photos/s);
	});

	it('V: with nothing on the way, says what it’s for, and Add photos picks images, several at once', () => {
		const body = page([]);

		expect(text(body)).toContain('Photos On the wall, when someone asks');
		expect(text(body)).toContain('Add photos here, or share them to FamilyHub from your photo app.');
		expect(text(body)).toContain('without where they were taken');
		expect(text(body)).toContain('JPEG, PNG or WebP, up to 30 at a time.');
		expect(body).toMatch(/<input[^>]*type="file"[^>]*>/);
		expect(body).toMatch(/accept="image\/\*"/);
		expect(body).toMatch(/multiple/);
		expect(text(body)).toContain('Add photos');
	});

	it('T: a row per photo, dated by when it was taken, with how it’s going', () => {
		const body = page([
			{ state: 'added' },
			{ state: 'sending', takenAt: '2026-11-28T16:40:00', progress: 0.6 },
			{ state: 'waiting', takenAt: '2026-11-29T10:05:00' }
		]);

		expect(text(body)).toContain('Adding 3 photos');
		expect(text(body)).toContain('Sat 28 Nov, 14:12 Added');
		expect(text(body)).toContain('Sat 28 Nov, 16:40 Sending');
		expect(text(body)).toContain('Sun 29 Nov, 10:05 Waiting');
		expect(text(body)).toContain('Add more photos');
	});

	it('U: all added, in green', () => {
		const body = page([{}, {}, {}]);

		expect(text(body)).toContain('Added 3 photos');
		expect(body).toContain('summary ok');
		expect(text(body)).toContain("All 3 added They'll be on the wall's Photos tab within a minute.");
	});

	it('W: already on the Hub, and back, in blue', () => {
		const body = page([{}, { state: 'already' }, { state: 'back' }]);

		expect(body).toContain('summary info');
		expect(text(body)).toContain('1 added 1 was already on the Hub. 1 had been deleted, and is back.');
		expect(text(body)).toContain('Already on the Hub');
		expect(text(body)).toContain('Back on the Hub: it had been deleted');
	});

	it('X: a HEIC, refused, with how to switch the camera off High efficiency pictures', () => {
		const body = page([{}, { state: 'heic', label: 'HEIC', thumb: null }]);

		expect(body).toContain('summary warn');
		expect(text(body)).toContain("1 couldn't be added: it's a HEIC photo");
		expect(text(body)).toContain('Advanced picture options, then Picture formats');
		expect(text(body)).toContain('Turn off High efficiency pictures');
		expect(text(body)).toContain("Can't be added: HEIC");
	});

	it('another type gets one line, with no box', () => {
		const body = page([{}, { state: 'other', label: 'GIF', thumb: null }]);

		expect(body).not.toContain('summary');
		expect(text(body)).toContain('Only JPEG, PNG and WebP photos can be added.');
		expect(text(body)).toContain("Can't be added: GIF");
	});

	it('Y: the Hub is full, in the backend’s words', () => {
		const uploads = page([{ state: 'full' }]);
		// The backend's words come from the 507; here they're set as the uploads would have them.
		expect(text(uploads)).toContain('Not added: the Hub is full');
	});

	it('Z: no signal, with the banner and each photo waiting', () => {
		const body = page([{ state: 'waiting' }, { state: 'waiting' }, { state: 'waiting' }], { reach: 'offline' });

		expect(text(body)).toContain("No signal 3 photos will send when you're back online.");
		expect(text(body)).toContain('3 photos waiting');
		expect(text(body)).toContain('waiting');
	});
});
