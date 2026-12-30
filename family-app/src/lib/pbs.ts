// Personal bests (AB#216): worked out here, in the family app, from an athlete's results. The backend keeps every
// result and never a PB (ADR 0021), so a PB can't get out of step with the results behind it. Small functions that
// take plain lists and give plain answers, with no screen or backend in them, so each is easy to read and to test
// (pbs.test.ts).
import { formatMargin, hundredths, type Kind } from './marks.ts';
import { addDays } from './repeats.ts';

/** How long a PB stays green and says New PB, in days. */
export const NEW_PB_DAYS = 14;

/** An event as run: its own event if its spec (hurdle height) or place differs, so each has its own PB. */
export interface RunEvent {
	id: string;
	name: string;
	kind: Kind;
	/** Free text such as 84cm, for events that need one. */
	spec: string | null;
	place: 'outdoor' | 'indoor' | 'road';
}

/** One athlete's mark at one event. */
export interface RunResult {
	id: string;
	athleteId: string;
	eventId: string;
	/** Seconds for a time, metres for a distance. */
	mark: number;
	/** The Household's local date as YYYY-MM-DD. */
	date: string;
	meeting: string | null;
	ageGroup: string | null;
}

/** A card on the board: an event, with the athlete's PB at it. */
export interface PbCard {
	event: RunEvent;
	/** The PB's mark, date, meeting and age group. */
	mark: number;
	date: string;
	meeting: string | null;
	ageGroup: string | null;
	/** Set in the last 14 days: green, with New PB. */
	newPb: boolean;
}

/** Whether a mark beats another: lower for a time, higher for a distance. Hundredths, so equal marks are equal. */
export function isBetter(kind: Kind, mark: number, than: number): boolean {
	return kind === 'time' ? hundredths(mark) < hundredths(than) : hundredths(mark) > hundredths(than);
}

/** The best of one athlete's results at one event. If a mark was matched later, the first one stays the PB. */
export function personalBest(kind: Kind, results: RunResult[]): RunResult | null {
	let best: RunResult | null = null;
	for (const result of results) {
		if (!best || isBetter(kind, result.mark, best.mark) || (result.mark === best.mark && result.date < best.date)) {
			best = result;
		}
	}
	return best;
}

/** Whether a PB set on date still counts as new, on today (both YYYY-MM-DD). */
export function isNewPb(date: string, today: string): boolean {
	return date >= addDays(today, -NEW_PB_DAYS);
}

/**
 * One athlete's board: a card for each event they've a result at, the event with their newest result first. Other
 * athletes' results are never counted. An event that was only ever added, with no result, has no card.
 */
export function boardFor(athleteId: string, events: RunEvent[], results: RunResult[], today: string): PbCard[] {
	const mine = results.filter((result) => result.athleteId === athleteId);
	const cards = events.flatMap((event) => {
		const here = mine.filter((result) => result.eventId === event.id);
		const best = personalBest(event.kind, here);
		if (!best) return [];
		const newest = here.reduce((latest, result) => (result.date > latest ? result.date : latest), '');
		const card: PbCard = {
			event,
			mark: best.mark,
			date: best.date,
			meeting: best.meeting,
			ageGroup: best.ageGroup,
			newPb: isNewPb(best.date, today)
		};
		return [{ card, newest }];
	});
	return cards
		.toSorted((a, b) => b.newest.localeCompare(a.newest) || a.card.event.name.localeCompare(b.card.event.name, 'en-GB'))
		.map(({ card }) => card);
}

/**
 * What the form says as a mark is typed: "A PB, by 1.47s", "A PB" for a first result, or null when it wouldn't be one.
 * results are the athlete's results at that event so far.
 */
export function pbWords(kind: Kind, mark: number, results: RunResult[]): string | null {
	const best = personalBest(kind, results);
	if (!best) return 'A PB';
	if (!isBetter(kind, mark, best.mark)) return null;
	return `A PB, by ${formatMargin(Math.abs(mark - best.mark), kind)}`;
}

/** How many events an athlete has results at and the date of the latest, for the athlete list and the heading. */
export function athleteSummary(athleteId: string, results: RunResult[]): { events: number; lastDate: string | null } {
	const mine = results.filter((result) => result.athleteId === athleteId);
	return {
		events: new Set(mine.map((result) => result.eventId)).size,
		lastDate: mine.reduce<string | null>(
			(latest, result) => (!latest || result.date > latest ? result.date : latest),
			null
		)
	};
}

/** The age group on the athlete's newest result that has one, to start the next one from. */
export function lastAgeGroup(athleteId: string, results: RunResult[]): string | null {
	const groups = results
		.filter((result) => result.athleteId === athleteId && result.ageGroup)
		.toSorted((a, b) => b.date.localeCompare(a.date));
	return groups[0]?.ageGroup ?? null;
}
