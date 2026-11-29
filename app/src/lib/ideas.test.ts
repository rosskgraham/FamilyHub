import { describe, expect, it } from 'vitest';
import {
	canBack,
	checkDue,
	CHECK_EVERY_MS,
	expired,
	IDEA_PARTS,
	leftToday,
	mostWantedFirst,
	sentWhen,
	whereItIs,
	type Idea
} from './ideas.ts';
import { VIEWS } from './views.ts';

const idea = (over: Partial<Idea> = {}): Idea => ({
	id: 1,
	sender: 'leo',
	senderName: 'Leo',
	kind: 'idea',
	part: null,
	text: 'A game where you guess the animal from its noise',
	at: '2026-10-28T08:00:00Z',
	cardId: 101,
	column: 'Idea',
	movedAt: '2026-10-28T08:00:00Z',
	backers: [],
	...over
});

describe('where an idea is', () => {
	it('is in kid words over five steps, the last green', () => {
		expect(whereItIs(idea({ column: 'Idea' }))).toEqual({ words: "Dad's thinking about it", steps: 1, shipped: false });
		expect(whereItIs(idea({ column: 'Refined' }))).toEqual({ words: 'Planned', steps: 2, shipped: false });
		expect(whereItIs(idea({ column: 'Active' }))).toEqual({ words: 'Being built', steps: 3, shipped: false });
		expect(whereItIs(idea({ column: 'In review' }))).toEqual({ words: 'Nearly there', steps: 4, shipped: false });
		expect(whereItIs(idea({ column: 'Done' }))).toEqual({ words: "It's on the Hub!", steps: 5, shipped: true });
	});

	it('is Not this time, with no steps, once removed', () => {
		expect(whereItIs(idea({ column: 'Removed' }))).toEqual({ words: 'Not this time', steps: 0, shipped: false });
	});

	it('is Not sent yet until it has a card', () => {
		expect(whereItIs(idea({ cardId: null, column: null }))).toEqual({
			words: 'Not sent yet',
			steps: 0,
			shipped: false
		});
	});

	it('counts a column the board adds later as still being thought about', () => {
		expect(whereItIs(idea({ column: 'Waiting' }))).toEqual({
			words: "Dad's thinking about it",
			steps: 1,
			shipped: false
		});
	});
});

describe('3 a day each', () => {
	const now = new Date('2026-10-20T22:30:00Z'); // 23:30 in the UK
	const sent = (at: string, sender = 'leo') => idea({ at, sender });

	it('counts what each person sent today, in the UK', () => {
		const ideas = [sent('2026-10-20T07:00:00Z'), sent('2026-10-20T21:00:00Z', 'maya'), sent('2026-10-20T22:00:00Z')];
		expect(leftToday(ideas, 'leo', now)).toBe(1);
		expect(leftToday(ideas, 'maya', now)).toBe(2);
		expect(leftToday(ideas, 'sam', now)).toBe(3);
	});

	it('never goes below none', () => {
		const ideas = [1, 2, 3, 4].map((h) => sent(`2026-10-20T0${h}:00:00Z`));
		expect(leftToday(ideas, 'leo', now)).toBe(0);
	});

	it('is 3 again after midnight UK time, even before midnight UTC', () => {
		const ideas = [1, 2, 3].map((h) => sent(`2026-10-20T1${h}:00:00Z`));
		expect(leftToday(ideas, 'leo', new Date('2026-10-20T22:59:00Z'))).toBe(0);
		// 00:01 on the 21st in the UK (BST) is still the 20th in UTC.
		expect(leftToday(ideas, 'leo', new Date('2026-10-20T23:01:00Z'))).toBe(3);
	});

	it('counts one sent just after midnight UK time as the new day', () => {
		const ideas = [sent('2026-10-20T23:05:00Z')];
		expect(leftToday(ideas, 'leo', new Date('2026-10-21T08:00:00Z'))).toBe(2);
		expect(leftToday(ideas, 'leo', new Date('2026-10-20T22:55:00Z'))).toBe(3);
	});
});

describe('dropping off the list', () => {
	const now = new Date('2026-11-20T12:00:00Z');
	const days = (n: number) => new Date(now.getTime() - n * 24 * 3600_000).toISOString();

	it('takes Not this time after 7 days', () => {
		expect(expired(idea({ column: 'Removed', movedAt: days(6.9) }), now)).toBe(false);
		expect(expired(idea({ column: 'Removed', movedAt: days(7) }), now)).toBe(true);
	});

	it("takes It's on the Hub! after 14 days", () => {
		expect(expired(idea({ column: 'Done', movedAt: days(13.9) }), now)).toBe(false);
		expect(expired(idea({ column: 'Done', movedAt: days(14) }), now)).toBe(true);
	});

	it('keeps everything else, however old', () => {
		expect(expired(idea({ column: 'Idea', movedAt: days(90) }), now)).toBe(false);
		expect(expired(idea({ column: 'Active', movedAt: days(90) }), now)).toBe(false);
		expect(expired(idea({ cardId: null, column: null, movedAt: null, at: days(90) }), now)).toBe(false);
	});
});

describe('when it was sent', () => {
	const now = new Date('2026-10-28T08:15:00Z'); // Wednesday
	it('is in words', () => {
		expect(sentWhen('2026-10-28T08:10:00Z', now)).toBe('Just now');
		expect(sentWhen('2026-10-28T06:00:00Z', now)).toBe('Today');
		expect(sentWhen('2026-10-27T19:00:00Z', now)).toBe('Yesterday');
		expect(sentWhen('2026-10-26T19:00:00Z', now)).toBe('Monday');
		expect(sentWhen('2026-10-22T19:00:00Z', now)).toBe('Thursday');
		expect(sentWhen('2026-10-21T19:00:00Z', now)).toBe('7 days ago');
		expect(sentWhen('2026-10-15T19:00:00Z', now)).toBe('13 days ago');
		expect(sentWhen('2026-10-14T19:00:00Z', now)).toBe('2 weeks ago');
	});

	it('goes by the UK day', () => {
		// 23:30 UTC on the 20th is 00:30 on the 21st in the UK (BST).
		expect(sentWhen('2026-10-20T23:30:00Z', new Date('2026-10-21T08:15:00Z'))).toBe('Today');
	});
});

describe('which part', () => {
	it('has a chip for each view on the bottom bar but Ideas, then Something else', () => {
		const views = VIEWS.map((v) => v.label).filter((label) => label !== 'Ideas');
		expect(IDEA_PARTS).toEqual([...views, 'Something else']);
	});
});

describe('reading where ideas are', () => {
	const sleep = { from: '22:00', until: '06:30' };
	const at = (iso: string) => new Date(iso);

	it('is due every 15 minutes', () => {
		const last = at('2026-10-28T08:00:00Z').getTime();
		expect(CHECK_EVERY_MS).toBe(15 * 60_000);
		expect(checkDue(at('2026-10-28T08:14:00Z'), last, sleep)).toBe(false);
		expect(checkDue(at('2026-10-28T08:15:00Z'), last, sleep)).toBe(true);
		expect(checkDue(at('2026-10-28T08:15:00Z'), null, sleep)).toBe(true);
	});

	it('waits through Sleep hours', () => {
		// 22:30 and 05:00 in the UK (GMT from 25 October).
		expect(checkDue(at('2026-10-28T22:30:00Z'), null, sleep)).toBe(false);
		expect(checkDue(at('2026-10-29T05:00:00Z'), null, sleep)).toBe(false);
		expect(checkDue(at('2026-10-29T06:30:00Z'), null, sleep)).toBe(true);
	});
});

describe('me too', () => {
	const backers = (...members: string[]) => members.map((member) => ({ member, name: member }));

	it('can be added while an idea is in Idea or Refined', () => {
		expect(canBack(idea({ column: 'Idea' }))).toBe(true);
		expect(canBack(idea({ column: 'Refined' }))).toBe(true);
	});

	it('stops once it’s being built, or done, or removed', () => {
		for (const column of ['Active', 'In review', 'Done', 'Removed']) expect(canBack(idea({ column }))).toBe(false);
	});

	it('waits until it’s reached the board', () => {
		expect(canBack(idea({ cardId: null, column: null }))).toBe(false);
	});

	it('puts the most backed first, then the newest', () => {
		const list = [
			idea({ id: 1, text: 'old, none', at: '2026-10-20T08:00:00Z' }),
			idea({ id: 2, text: 'new, none', at: '2026-10-28T08:00:00Z' }),
			idea({ id: 3, text: 'old, one', at: '2026-10-21T08:00:00Z', backers: backers('sam') }),
			idea({ id: 4, text: 'new, one', at: '2026-10-27T08:00:00Z', backers: backers('maya') }),
			idea({ id: 5, text: 'oldest, three', at: '2026-10-01T08:00:00Z', backers: backers('sam', 'maya', 'ross') })
		];
		expect(list.sort(mostWantedFirst).map((i) => i.text)).toEqual([
			'oldest, three',
			'new, one',
			'old, one',
			'new, none',
			'old, none'
		]);
	});

	it('puts the open ones first, then those being built, done or removed, each the most backed then the newest', () => {
		const list = [
			idea({ id: 1, text: 'done, two', column: 'Done', backers: backers('sam', 'maya') }),
			idea({ id: 2, text: 'planned, none', column: 'Refined', at: '2026-10-20T08:00:00Z' }),
			idea({ id: 3, text: 'being built, three', column: 'Active', backers: backers('sam', 'maya', 'ross') }),
			idea({ id: 4, text: 'idea, one', column: 'Idea', backers: backers('sam') }),
			idea({ id: 5, text: 'removed, none', column: 'Removed' }),
			idea({ id: 6, text: 'not sent yet', cardId: null, column: null, at: '2026-10-28T09:00:00Z' })
		];
		expect(list.sort(mostWantedFirst).map((i) => i.text)).toEqual([
			'idea, one',
			'not sent yet',
			'planned, none',
			'being built, three',
			'done, two',
			'removed, none'
		]);
	});

	it('keeps two sent at the same moment in a steady order, the later saved first', () => {
		const at = '2026-10-28T08:00:00Z';
		const list = [idea({ id: 1, text: 'first', at }), idea({ id: 2, text: 'second', at })];
		expect(list.sort(mostWantedFirst).map((i) => i.text)).toEqual(['second', 'first']);
	});
});
