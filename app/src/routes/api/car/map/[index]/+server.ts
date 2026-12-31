import { error } from '@sveltejs/kit';
import { loadCarMapImage } from '#lib/server/energy/index.ts';
import type { RequestHandler } from './$types';

// One of the images of the map of where the car's parked (AB#222), from the Hub's own copy, once /api/car/map says
// they're ready. 404 when there isn't one, and the page shows a plain pin. The browser mustn't keep it: the Hub only keeps the last
// place's.
export const GET: RequestHandler = async ({ params, url }) => {
	const image = await loadCarMapImage(url.searchParams.get('key') ?? '', Number(params.index));
	if (!image) error(404, 'No map of the car');
	return new Response(new Uint8Array(Buffer.from(image.data, 'base64')), {
		headers: {
			'content-type': image.type,
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, no-store'
		}
	});
};
