import { describe, expect, it } from 'vitest';
import { lastWeekLine, ordinal, placeLabel, playedToday, weekLabel, winsDetail } from './games.ts';

describe('placeLabel', () => {
	it('says the place, and Joint when it’s shared', () => {
		expect(placeLabel(1, false)).toBe('1st');
		expect(placeLabel(1, true)).toBe('Joint 1st');
		expect(placeLabel(3, false)).toBe('3rd');
	});

	it('uses English ordinals, teens included', () => {
		expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
			'1st',
			'2nd',
			'3rd',
			'4th',
			'11th',
			'12th',
			'13th',
			'21st',
			'22nd',
			'23rd',
			'101st',
			'111th'
		]);
	});
});

describe('winsDetail', () => {
	it('gives the wins in each game and the streak, shown from two days', () => {
		expect(winsDetail({ word: 3, number: 2, clock: 1, snake: 2, streak: 8 })).toBe(
			'Word 3 · Number 2 · Clock 1 · Snake 2 · 8 days in a row'
		);
		expect(winsDetail({ word: 0, number: 0, clock: 0, snake: 0, streak: 1 })).toBe(
			'Word 0 · Number 0 · Clock 0 · Snake 0'
		);
	});
});

describe('lastWeekLine', () => {
	const names = { maya: 'Maya', leo: 'Leo', sam: 'Sam' };

	it('names the winner and their wins', () => {
		expect(lastWeekLine({ members: ['maya'], wins: 9 }, names)).toBe('Maya won, with 9 wins');
		expect(lastWeekLine({ members: ['leo'], wins: 1 }, names)).toBe('Leo won, with 1 win');
	});

	it('names joint winners together', () => {
		expect(lastWeekLine({ members: ['leo', 'maya'], wins: 5 }, names)).toBe('Leo and Maya won, with 5 wins each');
		expect(lastWeekLine({ members: ['leo', 'maya', 'sam'], wins: 2 }, names)).toBe(
			'Leo, Maya and Sam won, with 2 wins each'
		);
	});
});

describe('weekLabel', () => {
	it('gives Monday to Sunday, with the month once if it’s the same', () => {
		expect(weekLabel('2026-11-23')).toBe('Mon 23 – Sun 29 Nov');
		expect(weekLabel('2026-11-30')).toBe('Mon 30 Nov – Sun 6 Dec');
	});
});

describe('playedToday', () => {
	it('counts who’s played out of everyone', () => {
		expect(playedToday(3, 4)).toBe('3 of 4 played today');
	});
});
