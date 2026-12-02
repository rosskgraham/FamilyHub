import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openHubDatabase } from '#lib/server/hub-db.ts';
import { createPhotoKeeper } from '#lib/server/photos/keeper.ts';

// A keeper over a temporary data folder and an in-memory database, with no backend, so no test reaches the Household's
// photos, in the backend or on the Pi.
vi.mock('$app/env/private', () => ({}));
const dir = await mkdtemp(join(tmpdir(), 'hub-photo-route-'));
const db = openHubDatabase(':memory:');
const keeper = createPhotoKeeper({ db: () => db, api: () => null, sampleOnly: false, dir });
vi.mock('#lib/server/photos/index.ts', () => ({ photos: keeper, changePhoto: keeper.apply }));

const { GET: getPhoto } = await import('./[id]/+server.ts');
const { GET: list, POST } = await import('./+server.ts');

const KEPT = '0000000a-0000-4000-8000-00000000000b';
const DELETED = '00000000-0000-4000-8000-000000000002';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

async function answer(handler: () => Promise<Response> | Response): Promise<{ status: number; response?: Response }> {
	try {
		const response = await handler();
		return { status: response.status, response };
	} catch (e) {
		// SvelteKit's error() throws its answer.
		return { status: (e as { status: number }).status };
	}
}

const photo = (id: string) => answer(() => getPhoto({ params: { id } } as unknown as Parameters<typeof getPhoto>[0]));

beforeAll(async () => {
	await mkdir(join(dir, 'photos'));
	const insert = db.prepare(
		`INSERT INTO photos (id, taken_at, added_by, added_at, width, height, deleted) VALUES (?, NULL, 'hub', ?, 1920, 1080, ?)`
	);
	insert.run(KEPT, '2026-12-01T10:00:00Z', 0);
	insert.run(DELETED, '2026-12-01T11:00:00Z', 1);
	await writeFile(join(dir, 'photos', `${KEPT}.jpg`), JPEG);
	await writeFile(join(dir, 'photos', `${DELETED}.jpg`), JPEG);
	// Something that isn't a photo, beside the photos folder.
	await writeFile(join(dir, 'hub.db'), 'not for the screen');
});
afterAll(async () => {
	db.close();
	await rm(dir, { recursive: true, force: true });
});

describe('GET /api/photos/[id] (AB#145)', () => {
	it('answers a kept photo as image/jpeg', async () => {
		const { status, response } = await photo(KEPT);
		expect(status).toBe(200);
		expect(response!.headers.get('content-type')).toBe('image/jpeg');
		expect(new Uint8Array(await response!.arrayBuffer())).toEqual(JPEG);
	});

	it.each([
		['an unknown id', '00000000-0000-4000-8000-000000000009'],
		['a deleted photo', DELETED],
		['a path out of the photos folder', '../hub'],
		['a path to another file', `${KEPT}/../../hub.db`],
		['an id in capitals', KEPT.toUpperCase()]
	])('answers 404 for %s', async (_, id) => {
		expect((await photo(id)).status).toBe(404);
	});
});

describe('GET and POST /api/photos (AB#145)', () => {
	it('lists the kept photos that aren’t deleted', async () => {
		const { response } = await answer(() => list({} as Parameters<typeof list>[0]));
		expect(await response!.json()).toEqual({
			photos: [{ id: KEPT, takenAt: null, addedBy: 'hub', addedAt: '2026-12-01T10:00:00Z', width: 1920, height: 1080 }]
		});
	});

	it.each([
		['no body', null],
		['another action', { action: 'rotate', id: KEPT }],
		['no id', { action: 'delete' }]
	])('refuses %s with 400', async (_, body) => {
		const request = new Request('http://hub/api/photos', { method: 'POST', body: JSON.stringify(body) });
		expect((await answer(() => POST({ request } as Parameters<typeof POST>[0]))).status).toBe(400);
	});
});
