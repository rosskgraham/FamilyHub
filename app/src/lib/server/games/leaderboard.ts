import type { GameToday, LastWeek, Leaderboard, LeaderRow } from '#lib/games.ts';
import { addDays, dayKey, startOfWeek, type DayKey } from '#lib/time.ts';
import { streak } from '#lib/word-game.ts';
import { now } from '../now.ts';
import { closestOn } from './clock-play.ts';
import { players, wordEndings, type GamesSetup } from './index.ts';
import { targetFor } from './numbers.ts';
import { bestOn } from './snake.ts';

// The Games front page (AB#113): who's played each game today, and this week's leaderboard. It's all worked out from
// the goes and results the Games already keep (ADR 0006), so nothing new is stored.

/** Each game, with the Members who've started or finished it today, in the Household's order. */
export function gamesToday({ household, store }: GamesSetup, day: DayKey = dayKey(now())): GameToday[] {
	const word = new Set(store.goes(day).map((g) => g.member));
	const numbers = new Set([
		...store.numberSteps(day).map((s) => s.member),
		...store.numberResults(day).map((r) => r.member)
	]);
	const clock = new Set(store.clockTries(day).map((t) => t.member));
	const snake = new Set(store.snakeScores(day).map((s) => s.member));
	const members = players(household);
	return [
		{ game: 'word', played: members.filter((m) => word.has(m)) },
		{ game: 'numbers', played: members.filter((m) => numbers.has(m)) },
		{ game: 'clock', played: members.filter((m) => clock.has(m)) },
		{ game: 'snake', played: members.filter((m) => snake.has(m)) }
	];
}

/** A Member's games, by day: the days they won Word and Number of the day, and the days they played for a streak. */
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
		finished: new Set([
			...endings.keys(),
			...results.map((r) => r.day),
			...store.clockTriesBy(member).map((t) => t.day),
			...store.snakeScoresBy(member).map((s) => s.day)
		])
	};
}

const within = (days: Set<DayKey>, from: DayKey, to: DayKey) => [...days].filter((d) => d >= from && d <= to).length;

/**
 * This week's leaderboard, Monday to Sunday in the Household's time, and last week's winner. A win is solving Word of
 * the day, finishing Number of the day exactly on its target, being the closest at Stop the clock, or having the best
 * score at Snake. The last two include a tie, and count only once their day is over. Every Member is listed. Members
 * with the same wins share a place, the longest current streak first, then by name.
 */
export function leaderboard(setup: GamesSetup, day: DayKey = dayKey(now())): Leaderboard {
	const from = startOfWeek(day);
	const lastFrom = addDays(from, -7);
	const lastTo = addDays(from, -1);
	const name = (member: string) => setup.household[member]?.name ?? member;

	// The days that are over, last week's and this week's, and who won Stop the clock and Snake on each.
	const over: DayKey[] = [];
	for (let d = lastFrom; d < day; d = addDays(d, 1)) over.push(d);
	const clockWinners = over.map((d) => [d, closestOn(setup.store, d)] as const);
	const snakeWinners = over.map((d) => [d, bestOn(setup.store, d)] as const);
	const daysWon = (winners: (readonly [DayKey, Set<string>])[], member: string) =>
		new Set(winners.filter(([, won]) => won.has(member)).map(([d]) => d));

	const members = players(setup.household).map((member) => {
		const record = recordOf(setup, member);
		const word = within(record.wordWins, from, day);
		const number = within(record.numberWins, from, day);
		const clockWins = daysWon(clockWinners, member);
		const clock = within(clockWins, from, day);
		const snakeWins = daysWon(snakeWinners, member);
		const snake = within(snakeWins, from, day);
		const lastWeek = [record.wordWins, record.numberWins, clockWins, snakeWins]
			.map((wins) => within(wins, lastFrom, lastTo))
			.reduce((sum, n) => sum + n);
		const wins = word + number + clock + snake;
		return { member, word, number, clock, snake, wins, streak: streak(record.finished, day), lastWeek };
	});

	members.sort((a, b) => b.wins - a.wins || b.streak - a.streak || name(a.member).localeCompare(name(b.member)));
	const rows: LeaderRow[] = members.map(({ member, word, number, clock, snake, wins, streak }) => ({
		member,
		place: 1 + members.filter((m) => m.wins > wins).length,
		joint: members.filter((m) => m.wins === wins).length > 1,
		wins,
		word,
		number,
		clock,
		snake,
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
