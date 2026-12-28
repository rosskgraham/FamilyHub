import { MOST_FRUIT } from '#lib/snake.ts';
import { dayKey, type DayKey } from '#lib/time.ts';
import { now } from '../now.ts';
import { players, type GamesSetup } from './index.ts';
import type { GameStore } from './store.ts';

// Snake at the wall (AB#203). The game is all on the screen, which sends a Member's score when a game ends, however it
// ends. Only their best each day is kept.

const DAY_MS = 86_400_000;

/** Each Member's best score on a day, for those who've eaten a fruit. */
export function snakeBests(store: GameStore, day: DayKey = dayKey(now())): Record<string, number> {
	return Object.fromEntries(store.snakeScores(day).map(({ member, score }) => [member, score]));
}

/** Who has a day's best score: more than one on a tie, and nobody if nobody's eaten a fruit. */
export function bestOn(store: GameStore, day: DayKey): Set<string> {
	const scores = store.snakeScores(day);
	const best = Math.max(...scores.map((s) => s.score));
	return new Set(scores.filter((s) => s.score === best).map((s) => s.member));
}

/** Everyone's best scores today, or why the score didn't count. */
export type ScoreResult =
	{ ok: true; bests: Record<string, number> } | { ok: false; problem: 'not a player' | 'not a score' };

/**
 * Keeps a Member's score, if it's their best that day. It counts for the day the game started, `ms` milliseconds ago,
 * so one still going at midnight counts for the day before.
 */
export function keepScore(
	{ household, store }: GamesSetup,
	member: string,
	score: number,
	ms: number,
	at: Date = now()
): ScoreResult {
	if (!players(household).includes(member)) return { ok: false, problem: 'not a player' };
	if (!Number.isInteger(score) || score < 1 || score > MOST_FRUIT || !(ms >= 0 && ms <= DAY_MS)) {
		return { ok: false, problem: 'not a score' };
	}
	const day = dayKey(new Date(at.getTime() - ms));
	store.recordScore({ day, member, score, at: at.toISOString() });
	return { ok: true, bests: snakeBests(store, dayKey(at)) };
}
