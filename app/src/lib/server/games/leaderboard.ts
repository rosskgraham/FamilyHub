import type { GameToday, LastWeek, Leaderboard, LeaderRow } from '#lib/games.ts';
import { addDays, dayKey, startOfWeek, type DayKey } from '#lib/time.ts';
import { streak } from '#lib/word-game.ts';
import { now } from '../now.ts';
import { players, wordEndings, type GamesSetup } from './index.ts';
import { targetFor } from './numbers.ts';

// The Games front page (AB#113): who's played each game today, and this week's leaderboard. It's all worked out from
// the goes and results the Games already keep (ADR 0006), so nothing new is stored.

/** Each game, with the Members who've started or finished it today, in the Household's order. */
export function gamesToday({ household, store }: GamesSetup, day: DayKey = dayKey(now())): GameToday[] {
	const word = new Set(store.goes(day).map((g) => g.member));
	const numbers = new Set([
		...store.numberSteps(day).map((s) => s.member),
		...store.numberResults(day).map((r) => r.member)
	]);
	const members = players(household);
	return [
		{ game: 'word', played: members.filter((m) => word.has(m)) },
		{ game: 'numbers', played: members.filter((m) => numbers.has(m)) }
	];
}

/** A Member's games, by day: the days they won each game, and the days they finished either. */
interface History {
	wordWins: Set<DayKey>;
	numberWins: Set<DayKey>;
	finished: Set<DayKey>;
}

function recordOf({ store }: GamesSetup, member: string): History {
	const endings = wordEndings(store, member);
	const results = store.numberResultsBy(member);
	return {
		wordWins: new Set([...endings].filter(([, end]) => end === 'solved').map(([d]) => d)),
		numberWins: new Set(results.filter((r) => r.value === targetFor(r.day)).map((r) => r.day)),
		finished: new Set([...endings.keys(), ...results.map((r) => r.day)])
	};
}

const within = (days: Set<DayKey>, from: DayKey, to: DayKey) => [...days].filter((d) => d >= from && d <= to).length;

/**
 * This week's leaderboard, Monday to Sunday in the Household's time, and last week's winner. A win is solving Word of
 * the day, or finishing Number of the day exactly on its target. Every Member is listed. Members with the same wins
 * share a place, the longest current streak first, then by name.
 */
export function leaderboard(setup: GamesSetup, day: DayKey = dayKey(now())): Leaderboard {
	const from = startOfWeek(day);
	const lastFrom = addDays(from, -7);
	const lastTo = addDays(from, -1);
	const name = (member: string) => setup.household[member]?.name ?? member;

	const members = players(setup.household).map((member) => {
		const record = recordOf(setup, member);
		const word = within(record.wordWins, from, day);
		const number = within(record.numberWins, from, day);
		const lastWeek = within(record.wordWins, lastFrom, lastTo) + within(record.numberWins, lastFrom, lastTo);
		return { member, word, number, wins: word + number, streak: streak(record.finished, day), lastWeek };
	});

	members.sort((a, b) => b.wins - a.wins || b.streak - a.streak || name(a.member).localeCompare(name(b.member)));
	const rows: LeaderRow[] = members.map(({ member, word, number, wins, streak }) => ({
		member,
		place: 1 + members.filter((m) => m.wins > wins).length,
		joint: members.filter((m) => m.wins === wins).length > 1,
		wins,
		word,
		number,
		streak
	}));

	const best = Math.max(0, ...members.map((m) => m.lastWeek));
	const lastWeek: LastWeek | null = best
		? {
				members: members
					.filter((m) => m.lastWeek === best)
					.map((m) => m.member)
					.sort((a, b) => name(a).localeCompare(name(b))),
				wins: best
			}
		: null;
	return { from, rows, lastWeek };
}
