import { error, json } from '@sveltejs/kit';
import { changePhoto, photos, type PhotoChange } from '#lib/server/photos/index.ts';
import type { RequestHandler } from './$types';

function parse(body: unknown): PhotoChange | null {
	if (typeof body !== 'object' || body === null) return null;
	const { action, id } = body as Record<string, unknown>;
	if ((action === 'delete' || action === 'restore') && typeof id === 'string') return { action, id };
	return null;
}

// The photos the Hub keeps a copy of and that aren't deleted, newest first, for the screen (AB#145).
export const GET: RequestHandler = () => json({ photos: photos.list() });

// Deletes a photo, or restores it (Undo). It's hidden or back at once; while the backend can't be reached the change
// waits in the queue, and the answer is 202.
export const POST: RequestHandler = async ({ request }) => {
	const change = parse(await request.json().catch(() => null));
	if (!change) error(400, 'Not a photo change');
	const status = await changePhoto(change);
	if (status === 404) error(404, 'No such photo');
	return json({ ok: true }, { status });
};
