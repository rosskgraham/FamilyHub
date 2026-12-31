import { loadCarPage } from '#lib/server/energy/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, setHeaders }) => {
	// It can say where the car is, which the browser mustn't keep (AB#222).
	setHeaders({ 'cache-control': 'private, no-store' });
	return loadCarPage(url.searchParams.get('car'));
};
