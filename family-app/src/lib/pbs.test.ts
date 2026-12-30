import { describe, expect, it } from 'vitest';
import {
	athleteSummary,
	boardFor,
	isNewPb,
	lastAgeGroup,
	pbWords,
	personalBest,
	type RunEvent,
	type RunResult
} from './pbs.ts';

// Made-up athletes, events and marks only: Alex and Sam.
const ALEX = 'alex';
const SAM = 'sam';

const m1500: RunEvent = { id: '1500', name: '1500m', kind: 'time', spec: null, place: 'outdoor' };
const hurdles: RunEvent = { id: '80h', name: '80m hurdles', kind: 'time', spec: '84cm', place: 'outdoor' };
const jump: RunEvent = { id: 'hj', name: 'High jump', kind: 'distance', spec: null, place: 'outdoor' };
const events = [m1500, hurdles, jump];

let n = 0;
function result(
	athlete: string,
	event: RunEvent,
	mark: number,
	date: string,
	extra: Partial<RunResult> = {}
): RunResult {
	return { id: `r${++n}`, athleteId: athlete, eventId: event.id, mark, date, meeting: null, ageGroup: null, ...extra };
}

describe('a personal best', () => {
	it('is the lowest time at a timed event', () => {
		const results = [
			result(ALEX, m1500, 285.1, '2026-06-01'),
			result(ALEX, m1500, 281.27, '2026-07-01'),
			result(ALEX, m1500, 283, '2026-08-01')
		];

		expect(personalBest('time', results)?.mark).toBe(281.27);
	});

	it('is the highest distance at a distance event', () => {
		const results = [
			result(ALEX, jump, 1.5, '2026-06-01'),
			result(ALEX, jump, 1.58, '2026-07-01'),
			result(ALEX, jump, 1.55, '2026-08-01')
		];

		expect(personalBest('distance', results)?.mark).toBe(1.58);
	});

	it('keeps the first date when a mark is matched', () => {
		const first = result(ALEX, m1500, 281.27, '2026-07-01', { meeting: 'County Open' });
		const second = result(ALEX, m1500, 281.27, '2026-08-01');

		expect(personalBest('time', [second, first])?.meeting).toBe('County Open');
	});

	it('is nothing with no results', () => {
		expect(personalBest('time', [])).toBeNull();
	});
});

describe('the board for one athlete', () => {
	const results = [
		result(ALEX, m1500, 285.1, '2026-06-01', { meeting: 'Club Open', ageGroup: 'U16' }),
		result(ALEX, m1500, 281.27, '2026-09-14', { meeting: 'County Open', ageGroup: 'U16' }),
		result(ALEX, hurdles, 12.64, '2026-08-09', { meeting: 'League match 4', ageGroup: 'U16' }),
		result(ALEX, jump, 1.58, '2026-07-19', { meeting: 'League match 3' }),
		// Another athlete's results never count, even when they're better.
		result(SAM, m1500, 250, '2026-12-01'),
		result(SAM, jump, 1.9, '2026-12-01')
	];

	it('has one card per event with its PB, date, meeting and age group', () => {
		const cards = boardFor(ALEX, events, results, '2026-12-29');

		expect(cards.map((card) => [card.event.name, card.mark, card.date, card.meeting, card.ageGroup])).toEqual([
			['1500m', 281.27, '2026-09-14', 'County Open', 'U16'],
			['80m hurdles', 12.64, '2026-08-09', 'League match 4', 'U16'],
			['High jump', 1.58, '2026-07-19', 'League match 3', null]
		]);
	});

	it('leaves out events the athlete has never run', () => {
		expect(boardFor(SAM, [m1500, hurdles], [result(SAM, m1500, 250, '2026-12-01')], '2026-12-29')).toHaveLength(1);
		expect(boardFor('nobody', events, results, '2026-12-29')).toEqual([]);
	});

	it('puts the event with the newest result first, whether or not that result is the PB', () => {
		const later = [...results, result(ALEX, jump, 1.5, '2026-11-01')];

		expect(boardFor(ALEX, events, later, '2026-12-29').map((card) => card.event.name)).toEqual([
			'High jump',
			'1500m',
			'80m hurdles'
		]);
	});

	it('marks a PB set in the last 14 days as new', () => {
		const recent = [result(ALEX, m1500, 281.27, '2026-12-20'), result(ALEX, jump, 1.58, '2026-10-01')];
		const cards = boardFor(ALEX, events, recent, '2026-12-29');

		expect(cards.map((card) => [card.event.name, card.newPb])).toEqual([
			['1500m', true],
			['High jump', false]
		]);
	});
});

describe('a new PB', () => {
	it('is one set in the last 14 days, counting the 14th', () => {
		expect(isNewPb('2026-12-29', '2026-12-29')).toBe(true);
		expect(isNewPb('2026-12-15', '2026-12-29')).toBe(true);
		expect(isNewPb('2026-12-14', '2026-12-29')).toBe(false);
	});

	it('counts across a month and a year', () => {
		expect(isNewPb('2026-12-25', '2027-01-05')).toBe(true);
		expect(isNewPb('2026-12-20', '2027-01-05')).toBe(false);
	});
});

describe('saying whether a typed mark is a PB, and by how much', () => {
	const before = [result(ALEX, m1500, 281.27, '2026-09-14'), result(ALEX, m1500, 290, '2026-06-01')];
	const jumps = [result(ALEX, jump, 1.58, '2026-07-19')];

	it('says by how much a faster time beats the PB', () => {
		expect(pbWords('time', 279.8, before)).toBe('A PB, by 1.47s');
	});

	it('says by how much a longer distance beats the PB', () => {
		expect(pbWords('distance', 1.61, jumps)).toBe('A PB, by 0.03m');
	});

	it('says nothing for a mark that is slower, or only matches', () => {
		expect(pbWords('time', 281.27, before)).toBeNull();
		expect(pbWords('time', 300, before)).toBeNull();
		expect(pbWords('distance', 1.5, jumps)).toBeNull();
	});

	it('says a first result is a PB, with nothing to beat', () => {
		expect(pbWords('time', 300, [])).toBe('A PB');
	});
});

describe('what the athlete list and the form need', () => {
	const results = [
		result(ALEX, m1500, 281.27, '2026-09-14', { ageGroup: 'U16' }),
		result(ALEX, jump, 1.58, '2026-12-05', { ageGroup: 'U17' }),
		result(ALEX, hurdles, 12.64, '2026-12-05')
	];

	it('counts events and finds the last result', () => {
		expect(athleteSummary(ALEX, results)).toEqual({ events: 3, lastDate: '2026-12-05' });
		expect(athleteSummary(SAM, results)).toEqual({ events: 0, lastDate: null });
	});

	it('uses the age group of the newest result that has one', () => {
		expect(lastAgeGroup(ALEX, results)).toBe('U17');
		expect(lastAgeGroup(SAM, results)).toBeNull();
	});
});
