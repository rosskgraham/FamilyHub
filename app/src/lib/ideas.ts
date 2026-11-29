// The Ideas tab (AB#116): ideas and bugs the Household sends from the wall, and where each is on Ross's board, in kid
// words. The rules here are shared by the server and the page.
import { inSleepHours, type SleepSchedule } from './sleep.ts';
import { addDays, dayKey, formatWeekday } from './time.ts';
import { VIEWS } from './views.ts';

export type IdeaKind = 'idea' | 'bug';

/** An idea as the Hub keeps it. */
export interface Idea {
	id: number;
	/** The Member who sent it, and their name then, in case they've left the Household since. */
	sender: string;
	senderName: string;
	kind: IdeaKind;
	/** For a bug: which part of the Hub. */
	part: string | null;
	text: string;
	/** When it was sent, as an ISO instant. */
	at: string;
	/** The card's id on the board, once the backend has made one. */
	cardId: number | null;
	/** The board column it's in, such as "Idea" or "Removed", once it has a card. */
	column: string | null;
	/** When it last changed state on the board, as an ISO instant. */
	movedAt: string | null;
	/** Who's said Me too (AB#117), in the order they did, with their name then. */
	backers: Backer[];
}

/** Someone backing someone else's idea. */
export interface Backer {
	member: string;
	name: string;
}

/** The most an idea can say. */
export const MAX_IDEA = 200;
/** How many each person can send in a UK day. */
export const PER_DAY = 3;

/** Which part of the Hub a bug is about: a chip per view on the bottom bar, then Something else. */
export const IDEA_PARTS: string[] = [...VIEWS.filter((v) => v.href !== '/ideas').map((v) => v.label), 'Something else'];

const DAY_MS = 24 * 3600_000;
/** How long Not this time, and It's on the Hub!, stay on the list. */
export const KEEP_REMOVED_MS = 7 * DAY_MS;
export const KEEP_DONE_MS = 14 * DAY_MS;

/** Where an idea is, for the list: kid words, how many of the five steps are filled, and whether it's shipped. */
export interface WhereItIs {
	words: string;
	steps: number;
	shipped: boolean;
}

const STEPS: Record<string, WhereItIs> = {
	Idea: { words: "Dad's thinking about it", steps: 1, shipped: false },
	Refined: { words: 'Planned', steps: 2, shipped: false },
	Active: { words: 'Being built', steps: 3, shipped: false },
	'In review': { words: 'Nearly there', steps: 4, shipped: false },
	Done: { words: "It's on the Hub!", steps: 5, shipped: true },
	Removed: { words: 'Not this time', steps: 0, shipped: false }
};

export function whereItIs(idea: Pick<Idea, 'cardId' | 'column'>): WhereItIs {
	if (idea.cardId === null) return { words: 'Not sent yet', steps: 0, shipped: false };
	return { ...(STEPS[idea.column ?? ''] ?? STEPS.Idea!) };
}

/** Whether Me too can be added or taken back: once an idea's on the board, until it's being built (AB#117). */
export function canBack(idea: Pick<Idea, 'cardId' | 'column'>): boolean {
	return idea.cardId !== null && (idea.column === 'Idea' || idea.column === 'Refined');
}

/** Being built or later, or removed: no longer open to Me too. One not sent yet is still open. */
const finished = (idea: Pick<Idea, 'cardId' | 'column'>) => idea.cardId !== null && !canBack(idea);

/**
 * The list's order (Ross, 29 Nov 2026): open ideas first, then those being built or later and removed, each the most
 * backed first, then the newest.
 */
export function mostWantedFirst(a: Idea, b: Idea): number {
	return (
		Number(finished(a)) - Number(finished(b)) ||
		b.backers.length - a.backers.length ||
		b.at.localeCompare(a.at) ||
		b.id - a.id
	);
}

/** How many more a Member can send today, in the UK. */
export function leftToday(ideas: Pick<Idea, 'sender' | 'at'>[], member: string, now: Date): number {
	const today = dayKey(now);
	const sent = ideas.filter((i) => i.sender === member && dayKey(new Date(i.at)) === today).length;
	return Math.max(0, PER_DAY - sent);
}

/** Whether an idea has been Not this time for a week, or It's on the Hub! for two, and so drops off. */
export function expired(idea: Pick<Idea, 'column' | 'movedAt'>, now: Date): boolean {
	if (!idea.movedAt) return false;
	const since = now.getTime() - Date.parse(idea.movedAt);
	if (idea.column === 'Removed') return since >= KEEP_REMOVED_MS;
	if (idea.column === 'Done') return since >= KEEP_DONE_MS;
	return false;
}

const JUST_NOW_MS = 15 * 60_000;

/** When it was sent, such as "Just now", "Yesterday", "Monday" or "9 days ago". */
export function sentWhen(at: string, now: Date): string {
	const sent = new Date(at);
	if (now.getTime() - sent.getTime() < JUST_NOW_MS) return 'Just now';
	const day = dayKey(sent);
	const today = dayKey(now);
	if (day >= today) return 'Today';
	if (day === addDays(today, -1)) return 'Yesterday';
	const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / DAY_MS);
	if (days < 7) return formatWeekday(day, 'long');
	if (days < 14) return `${days} days ago`;
	return `${Math.floor(days / 7)} weeks ago`;
}

/** How often the Hub reads where ideas are. */
export const CHECK_EVERY_MS = 15 * 60_000;

/** Whether it's time to read where ideas are: every 15 minutes, outside Sleep hours. */
export function checkDue(now: Date, lastCheck: number | null, sleep: SleepSchedule): boolean {
	if (inSleepHours(now, sleep)) return false;
	return lastCheck === null || now.getTime() - lastCheck >= CHECK_EVERY_MS;
}
