import { error } from '@sveltejs/kit';
import { loadCarPicture } from '#lib/server/energy/index.ts';
import type { RequestHandler } from './$types';

// Škoda's picture of the car, from the Hub's own copy (AB#219). The page asks for it with when it was fetched, so the
// screen may keep it. 404 when there isn't one, and the page shows its plain drawing.
export const GET: RequestHandler = async () => {
	const picture = await loadCarPicture();
	if (!picture) error(404, 'No picture of the car');
	return new Response(new Uint8Array(Buffer.from(picture.data, 'base64')), {
		headers: {
			'content-type': picture.type,
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=31536000, immutable'
		}
	});
};
