import { describe, expect, it, vi } from 'vitest';
import { sampleHousehold } from '#lib/household.ts';
import { addDays, dayKey, type DayKey } from '#lib/time.ts';

// Wednesday 25 November 2026, mid-morning in the UK. This week runs from Monday 23 to Sunday 29 November.
vi.mock('$app/env/private', () => ({ HUB_NOW: '2026-11-25T10:00:00Z', CALENDAR_SOURCE: 'sample' }));

const { leaderboard, gamesToday } = await import('./leaderboard.ts');
const { openGameStore } = await import('./store.ts');
const { wordFor } = await import('./today.ts');
const { answers } = await import('./words.ts');
const { targetFor } = await import('./numbers.ts');
const { targetTimeFor } = await import('./clock.ts');

const DAY = '2026-11-25';
const MONDAY = '2026-11-23';
const at = (day: DayKey) => `${day}T07:00:00.000Z`;

function setupWith() {
	const store = openGameStore(':memory:');
	const misses = (day: DayKey) =>
		['storm', 'clean', 'brick', 'judge', 'plant', 'tiger', 'beach'].filter((w) => w !== wordFor(day, answers));
	const play = {
		/** Solves the day's word, after `tries` misses. */
		solve(member: string, day: DayKey, tries = 0) {
			for (const word of misses(day).slice(0, tries)) store.record({ day, member, word, at: at(day) });
			store.record({ day, member, word: wordFor(day, answers), at: at(day) });
		},
		/** Six goes without the word. */
		lose(member: string, day: DayKey) {
			for (const word of misses(day).slice(0, 6)) store.record({ day, member, word, at: at(day) });
		},
		/** A go or two at the word, not finished. */
		start(member: string, day: DayKey) {
			store.record({ day, member, word: misses(day)[0]!, at: at(day) });
		},
		/** Finishes the day's numbers, `away` from the target. */
		finish(member: string, day: DayKey, away = 0) {
			store.recordResult({ day, member, value: targetFor(day) + away, at: at(day) });
		},
		/** A step at the numbers, not finished. */
		step(member: string, day: DayKey) {
			store.recordStep({ day, member, a: 1, op: '+', b: 1, at: at(day) });
		},
		/** A try at stopping the clock, so many hundredths late, or early if it's less than none. */
		stop(member: string, day: DayKey, late: number) {
			store.recordTry({ day, member, time: targetTimeFor(day) * 100 + late, at: at(day) });
		},
		/** A game of Snake, with so many fruit eaten. */
		snake(member: string, day: DayKey, score: number) {
			store.recordScore({ day, member, score, at: at(day) });
		}
	};
	return { setup: { household: sampleHousehold, store, sample: true }, play };
}

const row = (board: ReturnType<typeof leaderboard>, member: string) => board.rows.find((r) => r.member === member)!;

describe('wins this week', () => {
	it('counts a solved Word and a Number made exactly, from Monday to today', () => {
		const { setup, play } = setupWith();
		play.solve('maya', MONDAY);
		play.solve('maya', addDays(MONDAY, 1), 3);
		play.finish('maya', MONDAY);
		play.finish('maya', DAY);
		const maya = row(leaderboard(setup, DAY), 'maya');
		expect(maya).toMatchObject({ wins: 4, word: 2, number: 2 });
	});

	it('doesn’t count a Word not found, a Number finished off target, or a game not finished', () => {
		const { setup, play } = setupWith();
		play.lose('leo', MONDAY);
		play.finish('leo', MONDAY, 5);
		play.finish('leo', addDays(MONDAY, 1), -1);
		play.start('leo', DAY);
		play.step('leo', DAY);
		expect(row(leaderboard(setup, DAY), 'leo')).toMatchObject({ wins: 0, word: 0, number: 0 });
	});

	it('doesn’t count last week’s wins', () => {
		const { setup, play } = setupWith();
		play.solve('sam', addDays(MONDAY, -1));
		play.finish('sam', addDays(MONDAY, -1));
		expect(row(leaderboard(setup, DAY), 'sam')).toMatchObject({ wins: 0 });
	});

	it('goes by the Household’s day, so a week starts at midnight in the UK', () => {
		const { setup } = setupWith();
		// 23:30 on Sunday 27 September in UTC is 00:30 on Monday in the UK, in summer time.
		expect(leaderboard(setup, dayKey(new Date('2026-09-27T23:30:00Z'))).from).toBe('2026-09-28');
		expect(leaderboard(setup, DAY).from).toBe(MONDAY);
	});
});

describe('places', () => {
	it('lists every Member, with no wins if need be, most wins first', () => {
		const { setup, play } = setupWith();
		play.solve('sam', MONDAY);
		const board = leaderboard(setup, DAY);
		expect(board.rows.map((r) => r.member)).toEqual(['sam', 'leo', 'maya', 'ross']);
		expect(board.rows.map((r) => [r.place, r.joint, r.wins])).toEqual([
			[1, false, 1],
			[2, true, 0],
			[2, true, 0],
			[2, true, 0]
		]);
	});

	it('shares a place on a tie, longest current streak first, then by name, and the next place skips', () => {
		const { setup, play } = setupWith();
		// Ross and Leo have two wins each; Leo has finished a game every day for four days, Ross only this week.
		play.solve('ross', MONDAY);
		play.solve('ross', DAY);
		play.lose('leo', addDays(MONDAY, -1));
		play.finish('leo', addDays(MONDAY, -2), 3);
		play.solve('leo', MONDAY);
		play.finish('leo', addDays(MONDAY, 1));
		play.lose('leo', DAY);
		// Sam and Maya have one win each and the same streak, so they go by name.
		play.solve('sam', DAY);
		play.solve('maya', DAY);
		const board = leaderboard(setup, DAY);
		expect(board.rows.map((r) => [r.member, r.place, r.joint, r.wins, r.streak])).toEqual([
			['leo', 1, true, 2, 5],
			['ross', 1, true, 2, 1],
			['maya', 3, true, 1, 1],
			['sam', 3, true, 1, 1]
		]);
	});

	it('counts a streak across both games: a day with either finished keeps it going', () => {
		const { setup, play } = setupWith();
		play.solve('maya', addDays(DAY, -3));
		play.finish('maya', addDays(DAY, -2), 9);
		play.lose('maya', addDays(DAY, -1));
		expect(row(leaderboard(setup, DAY), 'maya').streak).toBe(3);
		play.finish('maya', DAY);
		expect(row(leaderboard(setup, DAY), 'maya').streak).toBe(4);
	});
});

describe('last week’s winner', () => {
	const LAST_MONDAY = addDays(MONDAY, -7);

	it('is the Member with the most wins from Monday to Sunday last week', () => {
		const { setup, play } = setupWith();
		play.solve('maya', LAST_MONDAY);
		play.finish('maya', addDays(LAST_MONDAY, 6));
		play.solve('leo', addDays(LAST_MONDAY, 3));
		// Not last week: the Sunday before it, and this week.
		play.solve('leo', addDays(LAST_MONDAY, -1));
		play.finish('leo', addDays(LAST_MONDAY, -1));
		play.solve('leo', MONDAY);
		play.finish('leo', MONDAY);
		expect(leaderboard(setup, DAY).lastWeek).toEqual({ members: ['maya'], wins: 2 });
	});

	it('names joint winners together, by name', () => {
		const { setup, play } = setupWith();
		play.solve('sam', LAST_MONDAY);
		play.finish('leo', LAST_MONDAY);
		expect(leaderboard(setup, DAY).lastWeek).toEqual({ members: ['leo', 'sam'], wins: 1 });
	});

	it('is left out if nobody won', () => {
		const { setup, play } = setupWith();
		play.lose('sam', LAST_MONDAY);
		play.finish('leo', LAST_MONDAY, 2);
		expect(leaderboard(setup, DAY).lastWeek).toBeNull();
	});
});

describe('a new week', () => {
	it('starts the table again from zero on Monday, and last week’s winner updates', () => {
		const { setup, play } = setupWith();
		const SUNDAY = addDays(MONDAY, 6);
		const NEXT_MONDAY = addDays(MONDAY, 7);
		play.solve('ross', MONDAY);
		play.solve('ross', SUNDAY);
		play.finish('sam', SUNDAY);

		const sunday = leaderboard(setup, SUNDAY);
		expect(sunday.from).toBe(MONDAY);
		expect(row(sunday, 'ross').wins).toBe(2);
		expect(sunday.lastWeek).toBeNull();

		const monday = leaderboard(setup, NEXT_MONDAY);
		expect(monday.from).toBe(NEXT_MONDAY);
		expect(monday.rows.every((r) => r.wins === 0 && r.place === 1 && r.joint)).toBe(true);
		expect(monday.lastWeek).toEqual({ members: ['ross'], wins: 2 });
	});
});

describe('Stop the clock’s Win', () => {
	const TUESDAY = addDays(MONDAY, 1);
	const SUNDAY = addDays(MONDAY, 6);
	const clockOf = (board: ReturnType<typeof leaderboard>) =>
		Object.fromEntries(board.rows.map((r) => [r.member, r.clock]));

	it('goes to the day’s closest once the day is over, and not before', () => {
		const { setup, play } = setupWith();
		play.stop('maya', TUESDAY, 40);
		play.stop('maya', TUESDAY, -8);
		play.stop('leo', TUESDAY, 9);
		expect(clockOf(leaderboard(setup, TUESDAY))).toEqual({ maya: 0, leo: 0, ross: 0, sam: 0 });
		expect(clockOf(leaderboard(setup, DAY))).toEqual({ maya: 1, leo: 0, ross: 0, sam: 0 });
	});

	it('goes to each on a tie, and to someone who’s the only one to play, with one try', () => {
		const { setup, play } = setupWith();
		play.stop('maya', MONDAY, 12);
		play.stop('leo', MONDAY, -12);
		play.stop('ross', MONDAY, 13);
		play.stop('sam', TUESDAY, 400);
		expect(clockOf(leaderboard(setup, DAY))).toEqual({ maya: 1, leo: 1, ross: 0, sam: 1 });
	});

	it('goes to the week that has just ended when it’s Sunday’s', () => {
		const { setup, play } = setupWith();
		play.stop('sam', SUNDAY, 3);
		expect(row(leaderboard(setup, SUNDAY), 'sam').wins).toBe(0);
		const monday = leaderboard(setup, addDays(MONDAY, 7));
		expect(row(monday, 'sam')).toMatchObject({ wins: 0, clock: 0 });
		expect(monday.lastWeek).toEqual({ members: ['sam'], wins: 1 });
	});

	it('adds to the total, with the Word and Number Wins as they were', () => {
		const { setup, play } = setupWith();
		play.solve('maya', MONDAY);
		play.finish('maya', TUESDAY);
		play.finish('maya', DAY);
		play.stop('maya', MONDAY, 1);
		expect(row(leaderboard(setup, DAY), 'maya')).toMatchObject({ wins: 4, word: 1, number: 2, clock: 1 });
	});

	it('isn’t needed for the streak: one try keeps it going, among the other games', () => {
		const { setup, play } = setupWith();
		play.stop('ross', MONDAY, 1);
		play.solve('leo', MONDAY);
		play.stop('leo', TUESDAY, 300);
		play.stop('ross', TUESDAY, 1);
		play.finish('leo', DAY, 4);
		expect(row(leaderboard(setup, DAY), 'leo')).toMatchObject({ clock: 0, streak: 3 });
	});
});

describe('Snake’s Win', () => {
	const TUESDAY = addDays(MONDAY, 1);
	const SUNDAY = addDays(MONDAY, 6);
	const snakeOf = (board: ReturnType<typeof leaderboard>) =>
		Object.fromEntries(board.rows.map((r) => [r.member, r.snake]));

	it('goes to the day’s best score once the day is over, and not before', () => {
		const { setup, play } = setupWith();
		play.snake('maya', TUESDAY, 3);
		play.snake('maya', TUESDAY, 12);
		play.snake('leo', TUESDAY, 11);
		expect(snakeOf(leaderboard(setup, TUESDAY))).toEqual({ maya: 0, leo: 0, ross: 0, sam: 0 });
		expect(snakeOf(leaderboard(setup, DAY))).toEqual({ maya: 1, leo: 0, ross: 0, sam: 0 });
	});

	it('goes to each on a tie, and to someone who’s the only one to play', () => {
		const { setup, play } = setupWith();
		play.snake('maya', MONDAY, 7);
		play.snake('leo', MONDAY, 7);
		play.snake('ross', MONDAY, 6);
		play.snake('sam', TUESDAY, 1);
		expect(snakeOf(leaderboard(setup, DAY))).toEqual({ maya: 1, leo: 1, ross: 0, sam: 1 });
	});

	it('goes to the week that has just ended when it’s Sunday’s, and adds to the other Wins', () => {
		const { setup, play } = setupWith();
		play.snake('sam', SUNDAY, 4);
		play.stop('sam', SUNDAY, 3);
		play.solve('sam', SUNDAY);
		play.snake('leo', MONDAY, 2);
		expect(row(leaderboard(setup, SUNDAY), 'leo')).toMatchObject({ wins: 1, snake: 1 });
		const monday = leaderboard(setup, addDays(MONDAY, 7));
		expect(row(monday, 'sam')).toMatchObject({ wins: 0, snake: 0 });
		expect(monday.lastWeek).toEqual({ members: ['sam'], wins: 3 });
	});

	it('isn’t needed for the streak: one fruit keeps it going, among the other games', () => {
		const { setup, play } = setupWith();
		play.solve('leo', MONDAY);
		play.snake('leo', TUESDAY, 1);
		play.snake('ross', TUESDAY, 9);
		play.stop('leo', DAY, 90);
		expect(row(leaderboard(setup, DAY), 'leo')).toMatchObject({ snake: 0, streak: 3 });
	});
});

describe('gamesToday', () => {
	it('lists who has started or finished each game today', () => {
		const { setup, play } = setupWith();
		play.solve('maya', DAY);
		play.start('leo', DAY);
		play.solve('sam', addDays(DAY, -1));
		play.finish('ross', DAY, 4);
		play.step('leo', DAY);
		play.stop('sam', DAY, 80);
		play.stop('maya', addDays(DAY, -1), 80);
		play.snake('leo', DAY, 1);
		play.snake('ross', addDays(DAY, -1), 8);
		expect(gamesToday(setup, DAY)).toEqual([
			{ game: 'word', played: ['maya', 'leo'] },
			{ game: 'numbers', played: ['ross', 'leo'] },
			{ game: 'clock', played: ['sam'] },
			{ game: 'snake', played: ['leo'] }
		]);
	});
});
