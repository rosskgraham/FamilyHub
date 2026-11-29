// What needs Ross, as the cog's count and Settings' Needs attention card show it (AB#71). The server builds the list
// (lib/server/attention.ts); this is the part the screen needs too.
import { addDays, dayKey, formatDayMonth, formatTime, type ClockFormat } from './time.ts';

/** Red needs doing; amber only needs watching. */
export type Level = 'red' | 'amber';

export interface AttentionItem {
	/** Which check it came from, such as "source:Calendar" or "temperature". */
	kind: string;
	level: Level;
	/** What's wrong, such as "Google needs signing in again". */
	what: string;
	/** What it means for the Hub. */
	means: string;
	/** What to do about it. */
	todo: string;
	/** Since when, as an ISO instant. */
	since: string;
}

/** Red before amber, then the oldest first. */
export function worstFirst(items: AttentionItem[]): AttentionItem[] {
	const rank = (item: AttentionItem) => (item.level === 'red' ? 0 : 1);
	return [...items].sort((a, b) => rank(a) - rank(b) || Date.parse(a.since) - Date.parse(b.since));
}

/** The colour of the worst item, or null with nothing to show. */
export function worstLevel(items: AttentionItem[]): Level | null {
	if (items.length === 0) return null;
	return items.some((i) => i.level === 'red') ? 'red' : 'amber';
}

/** "Since 07:40" today, "Since yesterday 21:14", or "Since 26 October 21:14" before that. */
export function formatSince(since: string | Date, now: Date, format: ClockFormat = '24h'): string {
	const at = new Date(since);
	const time = formatTime(at, format);
	const day = dayKey(at);
	const today = dayKey(now);
	if (day === today) return `Since ${time}`;
	if (day === addDays(today, -1)) return `Since yesterday ${time}`;
	return `Since ${formatDayMonth(day)} ${time}`;
}
