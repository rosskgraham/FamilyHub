import { CALENDAR_SOURCE } from '$app/env/private';
import { sampleHousehold, type Household } from '#lib/household.ts';
import type { ShownPhoto } from '#lib/photos.ts';
import { backend } from '../backend/index.ts';
import { liveConnected } from '../backend/live.ts';
import { announceListChanged } from '../changes.ts';
import { configuredHousehold } from '../household.ts';
import { hubDatabase } from '../hub-db.ts';
import { createPhotoKeeper, type PhotoChange } from './keeper.ts';
import { createSamplePhotos } from './sample.ts';

export type { KeptPhoto, PhotoChange } from './keeper.ts';

const sampleOnly = CALENDAR_SOURCE === 'sample';

/** The Hub's copies of the Household's photos, once the Hub has the backend's settings and certificate (AB#145). */
export const photos = createPhotoKeeper({
	db: hubDatabase,
	api: () => backend()?.request ?? null,
	sampleOnly,
	live: liveConnected,
	// The Photos tab shows a new photo as soon as the Hub has it (AB#146).
	changed: () => announceListChanged('photos')
});

/** With sample data, the sample Household's drawn photos instead (AB#146). */
const samples = createSamplePhotos();

export interface PhotoLibrary {
	/** Newest taken first. */
	photos: ShownPhoto[];
	/** Who added them. */
	owners: Household;
	sample: boolean;
}

/** The photos the wall shows: the Hub's copies, or with sample data the sample ones. */
export async function photoLibrary(at: Date): Promise<PhotoLibrary> {
	if (sampleOnly) return { photos: samples.list(at), owners: sampleHousehold, sample: true };
	const { household } = await configuredHousehold();
	const kept = photos.list().map((p) => ({ ...p, src: `/api/photos/${p.id}` }));
	return { photos: kept, owners: household, sample: false };
}

/** Deletes or restores a photo the wall shows: 200 once the backend has it, 202 while it waits, 404 if unknown. */
export async function changePhoto(change: PhotoChange): Promise<200 | 202 | 404> {
	return sampleOnly ? samples.apply(change) : photos.apply(change);
}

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
