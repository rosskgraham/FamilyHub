import { CALENDAR_SOURCE } from '$app/env/private';
import { backend } from '../backend/index.ts';
import { liveConnected } from '../backend/live.ts';
import { hubDatabase } from '../hub-db.ts';
import { createPhotoKeeper } from './keeper.ts';

export type { KeptPhoto, PhotoChange } from './keeper.ts';

/** The Hub's copies of the Household's photos, once the Hub has the backend's settings and certificate (AB#145). */
export const photos = createPhotoKeeper({
	db: hubDatabase,
	api: () => backend()?.request ?? null,
	sampleOnly: CALENDAR_SOURCE === 'sample',
	live: liveConnected
});

/** A live update from the backend saying the photos changed: the Hub catches up. Others are ignored. */
export async function onPhotosMessage(list: string): Promise<void> {
	if (list !== 'photos') return;
	await photos.catchUp();
}

/** Live updates reconnected, such as after the internet was out, so deletes and restores made meanwhile go now. */
export function onPhotosConnected(): void {
	photos
		.sendWaiting()
		.catch((e) => console.error('Photos: couldn’t send what was waiting:', e instanceof Error ? e.message : e));
}
