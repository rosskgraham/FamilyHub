import { now } from '#lib/server/now.ts';
import { photoLibrary } from '#lib/server/photos/index.ts';
import type { PageServerLoad } from './$types';

// The slideshow (AB#146): every photo, shuffled. Loaded again each minute like every page, so a photo added or deleted
// meanwhile joins or leaves it.
export const load: PageServerLoad = async () => {
	const at = now();
	const { photos, owners } = await photoLibrary(at);
	return { photos, owners, now: at.toISOString() };
};
