import { loadCarPage } from '#lib/server/energy/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => ({
	car: await loadCarPage(url.searchParams.get('car'))
});
