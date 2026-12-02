import { now } from '#lib/server/now.ts';
import { photoLibrary } from '#lib/server/photos/index.ts';
import type { PageServerLoad } from './$types';

// The Photos tab (AB#146). The screen loads it again every minute, and at once when the Hub has a new photo.
export const load: PageServerLoad = async ({ url }) => {
	const at = now();
	const { photos, owners, sample } = await photoLibrary(at);
	// `?photos=none`, with sample data only, to see the tab before anyone has added a photo.
	const none = sample && url.searchParams.get('photos') === 'none';
	return { photos: none ? [] : photos, owners, now: at.toISOString() };
};
