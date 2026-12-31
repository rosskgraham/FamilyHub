import { json } from '@sveltejs/kit';
import { loadCarMapState } from '#lib/server/energy/index.ts';
import type { RequestHandler } from './$types';

// Whether the map of where the car's parked is ready to show (AB#225). Asking has the Hub fetch its images, but the
// answer comes at once, so a slow OpenStreetMap never holds up another page. The Car page asks again while it's waiting.
export const GET: RequestHandler = async ({ url }) =>
	json(
		{ state: await loadCarMapState(url.searchParams.get('key') ?? '') },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
