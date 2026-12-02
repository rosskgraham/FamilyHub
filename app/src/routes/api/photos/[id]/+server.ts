import { error } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import { photos } from '#lib/server/photos/index.ts';
import type { RequestHandler } from './$types';

// A kept photo's file, from the Hub's own copy (AB#145). A photo's file never changes, so the screen may keep it. 404
// for an id that isn't a kept photo, or one that's deleted.
export const GET: RequestHandler = async ({ params }) => {
	const path = photos.file(params.id);
	if (!path) error(404, 'No such photo');
	const bytes = await readFile(path).catch(() => null);
	if (!bytes) error(404, 'No such photo');
	return new Response(new Uint8Array(bytes), {
		headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' }
	});
};
