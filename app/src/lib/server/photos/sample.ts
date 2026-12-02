// The sample Household's photos, for the Photos tab with sample data (AB#146): drawings in static/sample-photos, made by
// scripts/sample-photos.mjs, never real photos. Deleting and Undo work on them in memory, until the app restarts.
import type { ShownPhoto } from '#lib/photos.ts';
import type { PhotoChange } from './keeper.ts';

const DRAWINGS = 12;
const COUNT = 18;
// The drawings that are portrait, as drawn.
const PORTRAIT = new Set([5, 9]);
const ADDERS = ['maya', 'sam', 'ross', 'leo'];
const DAY_MS = 24 * 60 * 60_000;

/** A sample photo's id: sample-01 to sample-18. */
const idOf = (n: number) => `sample-${String(n).padStart(2, '0')}`;

export interface SamplePhotos {
	/** The sample photos not deleted, newest taken first, dated back from `now`. */
	list(now: Date): ShownPhoto[];
	apply(change: PhotoChange): 200 | 404;
}

export function createSamplePhotos(): SamplePhotos {
	const deleted = new Set<string>();
	return {
		list(now) {
			const photos: ShownPhoto[] = [];
			for (let n = 1; n <= COUNT; n++) {
				const id = idOf(n);
				if (deleted.has(id)) continue;
				const drawing = ((n - 1) % DRAWINGS) + 1;
				// Taken a day or two apart, mid-afternoon; each added the day after.
				const taken = new Date(now.getTime() - (n * 2 - 1) * DAY_MS);
				const takenAt = `${taken.toISOString().slice(0, 10)}T15:${String(10 + n).padStart(2, '0')}:00`;
				const portrait = PORTRAIT.has(drawing);
				photos.push({
					id,
					takenAt,
					addedBy: ADDERS[n % ADDERS.length]!,
					addedAt: new Date(taken.getTime() + DAY_MS).toISOString(),
					width: portrait ? 810 : 1440,
					height: 1080,
					src: `/sample-photos/${String(drawing).padStart(2, '0')}.jpg`
				});
			}
			return photos;
		},
		apply({ action, id }) {
			const n = Number(id.replace(/^sample-/, ''));
			if (!/^sample-\d\d$/.test(id) || n < 1 || n > COUNT) return 404;
			if (action === 'delete') deleted.add(id);
			else deleted.delete(id);
			return 200;
		}
	};
}
