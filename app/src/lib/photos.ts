// The wall's Photos tab and slideshow (AB#146, Feature #16): what it says about a photo, and the slideshow's order.
import type { Household } from './household.ts';
import { addDays, dayKey, formatDayMonth, formatWeekday } from './time.ts';

/** A photo as the screen has it: the Hub's copy (AB#145), or a drawn sample. */
export interface ShownPhoto {
	id: string;
	/** As the phone read it from the photo, with no time zone, or null if it had none. */
	takenAt: string | null;
	/** A Member's id. */
	addedBy: string;
	addedAt: string;
	width: number;
	height: number;
	/** Where the screen loads it from. */
	src: string;
}

/** About 10 seconds a photo (Ross, 1 December 2026). */
export const SLIDE_MS = 10_000;
/** How long a tap on the slideshow keeps it paused, with its controls, before it plays on. */
export const CONTROLS_MS = 8_000;
/** How long Undo shows after a photo's deleted. */
export const UNDO_MS = 8_000;
/** The slideshow's page, which stays on past the two-minute return to Today until Sleep starts. */
export const SLIDESHOW_PATH = '/photos/slideshow';

/** Where a slideshow is: the round's order, and which in it is showing. */
export interface Slideshow {
	order: string[];
	at: number;
}

/** A copy of the list in a random order (Fisher–Yates). */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j]!, out[i]!];
	}
	return out;
}

/** A new slideshow of the photos, shuffled, beginning with `from` if it's one of them. */
export function startSlideshow(ids: readonly string[], from: string | null, random = Math.random): Slideshow {
	if (from && ids.includes(from)) {
		return {
			order: [
				from,
				...shuffle(
					ids.filter((id) => id !== from),
					random
				)
			],
			at: 0
		};
	}
	return { order: shuffle(ids, random), at: 0 };
}

export function currentSlide(show: Slideshow): string | undefined {
	return show.order[show.at];
}

/**
 * The next photo: the round's next one that's still there, or, at the end of a round, a new round of every photo there
 * now, shuffled again, never beginning with the one just shown.
 */
export function nextSlide(show: Slideshow, ids: readonly string[], random = Math.random): Slideshow {
	const there = new Set(ids);
	for (let i = show.at + 1; i < show.order.length; i++) {
		if (there.has(show.order[i]!)) return { order: show.order, at: i };
	}
	const order = shuffle(ids, random);
	if (order.length > 1 && order[0] === currentSlide(show)) [order[0], order[1]] = [order[1]!, order[0]!];
	return { order, at: 0 };
}

/** The day a photo was taken, or added if it has no date: "Saturday 14 November", with the year if it isn't this one. */
export function photoDate(photo: Pick<ShownPhoto, 'takenAt' | 'addedAt'>, now: Date): string {
	// A date taken is the phone's own wall-clock time, so its day is as written.
	const day = photo.takenAt ? photo.takenAt.slice(0, 10) : dayKey(new Date(photo.addedAt));
	const year = day.slice(0, 4) === dayKey(now).slice(0, 4) ? '' : ` ${day.slice(0, 4)}`;
	return `${formatWeekday(day, 'long')} ${formatDayMonth(day)}${year}`;
}

const DAY_MS = 24 * 60 * 60_000;

/** Who added it and when: "Added by Maya · 3 days ago", or "Added 3 days ago" for someone who's left the Household. */
export function addedLine(photo: Pick<ShownPhoto, 'addedBy' | 'addedAt'>, owners: Household, now: Date): string {
	const day = dayKey(new Date(photo.addedAt));
	const today = dayKey(now);
	const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / DAY_MS);
	const when =
		days <= 0
			? 'today'
			: day === addDays(today, -1)
				? 'yesterday'
				: days < 14
					? `${days} days ago`
					: days < 60
						? `${Math.floor(days / 7)} weeks ago`
						: `${Math.floor(days / 30)} months ago`;
	const name = owners[photo.addedBy]?.name;
	return name ? `Added by ${name} · ${when}` : `Added ${when}`;
}
