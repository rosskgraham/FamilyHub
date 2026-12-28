// The Games Section's games (AB#91) and its front page (AB#113): what the screen and the server share.

import { addDays, type DayKey } from './time.ts';
import { STREAK_SHOWN_FROM } from './word-game.ts';

/** The games in the Games Section. */
export type GameName = 'word' | 'numbers' | 'clock' | 'snake' | 'wars';

/** Each game's name, what it is in a line, and the page it opens on. */
export const GAMES: Record<GameName, { name: string; about: string; href: string }> = {
	word: {
		name: 'Word of the day',
		about: 'A new five-letter word every day. Six goes to find it.',
		href: '/games/word'
	},
	numbers: {
		name: 'Number of the day',
		about: 'Six numbers and a target. Add, take away, times and divide to reach it.',
		href: '/games/numbers'
	},
	clock: {
		name: 'Stop the clock',
		about: 'Stop the hidden clock as close to the time as you can. Three tries.',
		href: '/games/clock'
	},
	snake: {
		name: 'Snake',
		about: 'Swipe to turn. Eat the fruit, and don’t run into yourself.',
		href: '/games/snake'
	},
	wars: {
		name: 'Family Wars',
		about: 'Two players · play any time, just for fun',
		href: '/games/wars'
	}
};

/** A game on the front page, with the Members who've started or finished it today. */
export interface GameToday {
	game: GameName;
	played: string[];
}

/** A Member's row in this week's leaderboard. */
export interface LeaderRow {
	member: string;
	/** 1 for the most wins. Members with the same wins share a place. */
	place: number;
	/** Whether another Member shares the place. */
	joint: boolean;
	wins: number;
	/** Words solved this week. */
	word: number;
	/** Numbers finished exactly on target this week. */
	number: number;
	/** Days this week, before today, on which they were the closest at Stop the clock. */
	clock: number;
	/** Days this week, before today, on which they had the best score at Snake. */
	snake: number;
	/** Days in a row with a finished game of any kind, a try at Stop the clock, or a fruit eaten at Snake. */
	streak: number;
}

/** Last week's winners, more than one on a tie, and how many wins they had. */
export interface LastWeek {
	members: string[];
	wins: number;
}

/** This week's leaderboard, Monday to Sunday, and last week's winner, if anyone won. */
export interface Leaderboard {
	/** This week's Monday. */
	from: DayKey;
	rows: LeaderRow[];
	lastWeek: LastWeek | null;
}

export function ordinal(n: number): string {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
	return `${n}${suffix}`;
}

/** For example "3rd", or "Joint 1st". */
export function placeLabel(place: number, joint: boolean): string {
	return joint ? `Joint ${ordinal(place)}` : ordinal(place);
}

/** For example "Word 3 · Number 2 · Clock 1 · Snake 1 · 8 days in a row". The streak shows from two days, as on the game cards. */
export function winsDetail({
	word,
	number,
	clock,
	snake,
	streak
}: Pick<LeaderRow, 'word' | 'number' | 'clock' | 'snake' | 'streak'>): string {
	const wins = `Word ${word} · Number ${number} · Clock ${clock} · Snake ${snake}`;
	return streak >= STREAK_SHOWN_FROM ? `${wins} · ${streak} days in a row` : wins;
}

function together(names: string[]): string {
	return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** For example "Maya won, with 9 wins", or "Leo and Maya won, with 5 wins each". */
export function lastWeekLine({ members, wins }: LastWeek, names: Record<string, string>): string {
	const count = `${wins} ${wins === 1 ? 'win' : 'wins'}`;
	return `${together(members.map((m) => names[m] ?? m))} won, with ${count}${members.length > 1 ? ' each' : ''}`;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
const month = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' });
const noon = (key: DayKey) => new Date(`${key}T12:00:00Z`);

/** A week from its Monday, for example "Mon 23 – Sun 29 Nov", or "Mon 30 Nov – Sun 6 Dec". */
export function weekLabel(monday: DayKey): string {
	const sunday = addDays(monday, 6);
	const [from, to] = [noon(monday), noon(sunday)];
	const fromMonth = month.format(from);
	const toMonth = month.format(to);
	const start = `${dayMonth.format(from)}${fromMonth === toMonth ? '' : ` ${fromMonth}`}`;
	return `${start} – ${dayMonth.format(to)} ${toMonth}`;
}

/** For example "3 of 4 played today". */
export function playedToday(played: number, everyone: number): string {
	return `${played} of ${everyone} played today`;
}
