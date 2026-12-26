import { awayFrom, longestTry, MAX_TRIES, type ClockCard, type ClockGame } from '#lib/clock-game.ts';
import { dayKey, type DayKey } from '#lib/time.ts';
import { streak } from '#lib/word-game.ts';
import { now } from '../now.ts';
import { targetTimeFor } from './clock.ts';
import { players, type GamesSetup } from './index.ts';
import type { GameStore } from './store.ts';

// Stop the clock at the wall (AB#132). The screen times each try and sends it once it's over, so one that's
// interrupted is never sent and never used up.

/** How far each Member's closest try on a day was from the target time, in hundredths. */
function closestTries(store: GameStore, day: DayKey): Map<string, number> {
	const target = targetTimeFor(day);
	const closest = new Map<string, number>();
	for (const { member, time } of store.clockTries(day)) {
		closest.set(member, Math.min(closest.get(member) ?? Infinity, awayFrom(time, target)));
	}
	return closest;
}

/** Who's the closest on a day: more than one on a tie, and nobody if nobody's played. */
export function closestOn(store: GameStore, day: DayKey): Set<string> {
	const closest = closestTries(store, day);
	const best = Math.min(...closest.values());
	return new Set([...closest].filter(([, away]) => away === best).map(([member]) => member));
}

/** Each Member's card for Stop the clock. One try is enough for a day of the streak. */
export function clockCards({ household, store }: GamesSetup, day: DayKey = dayKey(now())): ClockCard[] {
	const tries = store.clockTries(day);
	const closest = closestTries(store, day);
	const leaders = closestOn(store, day);
	return players(household).map((member) => ({
		member,
		tries: tries.filter((t) => t.member === member).length,
		away: closest.get(member) ?? null,
		leads: leaders.has(member),
		streak: streak(new Set(store.clockTriesBy(member).map((t) => t.day)), day)
	}));
}

/** A Member's game on a day: the target time, their tries, and how everyone's doing. */
export function clockGame(setup: GamesSetup, member: string, day: DayKey = dayKey(now())): ClockGame {
	return {
		day,
		target: targetTimeFor(day),
		tries: setup.store
			.clockTries(day)
			.filter((t) => t.member === member)
			.map((t) => t.time),
		cards: clockCards(setup, day)
	};
}

/** The game after a try, or why the try didn't count. */
export type TryResult =
	{ ok: true; game: ClockGame } | { ok: false; problem: 'not a player' | 'not today' | 'finished' | 'not a time' };

/**
 * Keeps a Member's try, its time in hundredths. `day` is the day whose target time it was for: a try that ends after
 * midnight is for a day that's over, so it counts for neither day.
 */
export function makeTry(setup: GamesSetup, member: string, day: string, time: number, at: Date = now()): TryResult {
	if (!players(setup.household).includes(member)) return { ok: false, problem: 'not a player' };
	const today = dayKey(at);
	if (day !== today) return { ok: false, problem: 'not today' };
	const game = clockGame(setup, member, today);
	if (game.tries.length >= MAX_TRIES) return { ok: false, problem: 'finished' };
	if (!Number.isInteger(time) || time < 0 || time > longestTry(game.target))
		return { ok: false, problem: 'not a time' };
	setup.store.recordTry({ day: today, member, time, at: at.toISOString() });
	return { ok: true, game: clockGame(setup, member, today) };
}
