import { describe, expect, it } from 'vitest';
import {
	changeFor,
	monthDays,
	monthOf,
	monthTitle,
	pickDate,
	pickEvery,
	pickRepeat,
	repeatChoices,
	shiftMonth,
	toggleDay,
	type PanelFields
} from './todo-panel.ts';
import type { Todo } from './todos.ts';

// Monday 30 November 2026.
const TODAY = '2026-11-30';

const todo = (fields: Partial<Todo> = {}): Todo => ({
	id: 't1',
	text: 'Change the water filter',
	due: '2026-12-07',
	tickedOff: false,
	repeat: 'FREQ=MONTHLY;BYDAY=1MO',
	repeatWords: 'Every month on the first Monday',
	next: '2027-01-04',
	...fields
});
const fields = (f: Partial<PanelFields> = {}): PanelFields => ({ text: 'Bins', due: null, repeat: null, ...f });

describe('the panel’s date and repeat, as the family app’s TodoSheet has them', () => {
	it('picking a repeat with no date sets today', () => {
		expect(pickRepeat(fields(), 'FREQ=WEEKLY;BYDAY=MO', TODAY)).toEqual(
			fields({ due: TODAY, repeat: 'FREQ=WEEKLY;BYDAY=MO' })
		);
		expect(pickRepeat(fields({ due: '2026-12-07' }), 'FREQ=DAILY', TODAY)).toMatchObject({ due: '2026-12-07' });
		expect(pickRepeat(fields({ due: '2026-12-07', repeat: 'FREQ=DAILY' }), null, TODAY)).toMatchObject({
			due: '2026-12-07',
			repeat: null
		});
	});

	it('No date sets Doesn’t repeat', () => {
		expect(pickDate(fields({ due: '2026-12-07', repeat: 'FREQ=DAILY' }), null)).toEqual(fields());
	});

	it('moving the date moves the repeat with it', () => {
		// Mon 7 Dec to Wed 9 Dec.
		const monday = fields({ due: '2026-12-07', repeat: 'FREQ=WEEKLY;BYDAY=MO' });
		expect(pickDate(monday, '2026-12-09').repeat).toBe('FREQ=WEEKLY;BYDAY=WE');
		const twoDays = fields({ due: '2026-12-07', repeat: 'FREQ=WEEKLY;BYDAY=MO,TH' });
		expect(pickDate(twoDays, '2026-12-09').repeat).toBe('FREQ=WEEKLY;BYDAY=MO,WE,TH');
		const monthly = fields({ due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' });
		expect(pickDate(monthly, '2026-12-17').repeat).toBe('FREQ=MONTHLY;BYDAY=3TH');
		expect(pickDate(fields(), '2026-12-09')).toEqual(fields({ due: '2026-12-09' }));
	});

	it('turns weekly days on and off, but never the last one, and picks the weekly repeat for a day tapped', () => {
		const monday = fields({ due: '2026-12-07', repeat: 'FREQ=WEEKLY;BYDAY=MO' });
		const both = toggleDay(monday, 'TH', TODAY);
		expect(both.repeat).toBe('FREQ=WEEKLY;BYDAY=MO,TH');
		expect(toggleDay(both, 'MO', TODAY).repeat).toBe('FREQ=WEEKLY;BYDAY=TH');
		expect(toggleDay(monday, 'MO', TODAY)).toEqual(monday);
		// A day tapped while another repeat is picked: weekly, on the date's day and that one.
		expect(toggleDay(fields({ due: '2026-12-07', repeat: 'FREQ=DAILY' }), 'FR', TODAY).repeat).toBe(
			'FREQ=WEEKLY;BYDAY=FR'
		);
		// With no date, the repeat counts from today, which it sets.
		expect(toggleDay(fields(), 'TU', TODAY)).toMatchObject({ due: TODAY, repeat: 'FREQ=WEEKLY;BYDAY=TU' });
	});

	it('offers the date’s presets, and keeps a repeat set on a phone that isn’t one of them, picked', () => {
		expect(repeatChoices('2026-12-07', null).map((c) => c.label)).toEqual([
			'Doesn’t repeat',
			'Every day',
			'Every week on Monday',
			'Every 2 weeks on Monday',
			'Every month on the 7th',
			'Every month on the first Monday',
			'Every year on 7 December'
		]);
		const fortnightly = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH';
		expect(repeatChoices('2026-12-07', fortnightly)[1]).toEqual({
			label: 'Every 2 weeks on Monday and Thursday',
			repeat: fortnightly
		});
		// A weekly repeat on several days is the weekly row, with its days, not another choice.
		expect(repeatChoices('2026-12-07', 'FREQ=WEEKLY;BYDAY=MO,TH')).toHaveLength(7);
	});

	it('leaves every N days, weeks or months to its own row, not another choice (AB#171)', () => {
		expect(repeatChoices('2026-12-07', 'FREQ=DAILY;INTERVAL=60')).toHaveLength(7);
		expect(repeatChoices('2026-12-07', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH')).toHaveLength(7);
	});

	it('picks every N days, weeks or months from the date, or today with none (AB#171)', () => {
		expect(pickEvery(fields({ due: '2026-12-07' }), { n: 60, unit: 'days' }, TODAY)).toEqual(
			fields({ due: '2026-12-07', repeat: 'FREQ=DAILY;INTERVAL=60' })
		);
		expect(pickEvery(fields(), { n: 3, unit: 'weeks' }, TODAY)).toEqual(
			fields({ due: TODAY, repeat: 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO' })
		);
		expect(pickEvery(fields({ due: '2026-12-07' }), { n: 2, unit: 'months' }, TODAY).repeat).toBe(
			'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7'
		);
	});

	it('stops every N months when the date moves past the 28th (AB#171)', () => {
		const everyTwo = fields({ due: '2026-12-07', repeat: 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=7' });
		expect(pickDate(everyTwo, '2026-12-30')).toEqual(fields({ due: '2026-12-30' }));
		expect(pickDate(everyTwo, '2026-12-10').repeat).toBe('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=10');
	});
});

describe('what Add and Save send', () => {
	it('adds the text, and the date and repeat when set', () => {
		expect(changeFor(null, fields({ text: ' Descale the kettle ' }))).toEqual({
			action: 'add',
			text: 'Descale the kettle',
			due: null
		});
		expect(
			changeFor(null, fields({ text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }))
		).toEqual({ action: 'add', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' });
	});

	it('sends nothing with no text', () => {
		expect(changeFor(null, fields({ text: '  ' }))).toBeNull();
		expect(changeFor(todo(), fields({ text: '' }))).toBeNull();
	});

	it('edits only what changed', () => {
		const t = todo();
		const same = { text: t.text, due: t.due, repeat: t.repeat };
		expect(changeFor(t, { ...same, text: 'Change the filter' })).toEqual({
			action: 'edit',
			id: 't1',
			text: 'Change the filter'
		});
		expect(changeFor(t, { ...same, repeat: null })).toEqual({ action: 'edit', id: 't1', repeat: null });
		expect(changeFor(t, { ...same, due: null, repeat: null })).toEqual({
			action: 'edit',
			id: 't1',
			due: null,
			repeat: null
		});
		expect(changeFor(t, same)).toBeNull();
		// Spaces round the same words change nothing.
		expect(changeFor(t, { ...same, text: ` ${t.text} ` })).toBeNull();
	});
});

describe('the calendar', () => {
	it('opens on the To-do’s month, or this month', () => {
		expect(monthOf('2026-12-07', TODAY)).toBe('2026-12');
		expect(monthOf(null, TODAY)).toBe('2026-11');
	});

	it('moves a month at a time, across years', () => {
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
		expect(shiftMonth('2026-01', -1)).toBe('2025-12');
		expect(monthTitle('2026-12')).toBe('December 2026');
	});

	it('shows whole weeks, Monday first, with the days of other months marked', () => {
		const days = monthDays('2026-12');
		// December 2026 starts on a Tuesday and ends on a Thursday: Mon 30 Nov to Sun 3 Jan, as on board H.
		expect(days).toHaveLength(35);
		expect(days[0]).toEqual({ date: '2026-11-30', inMonth: false });
		expect(days[1]).toEqual({ date: '2026-12-01', inMonth: true });
		expect(days.at(-1)).toEqual({ date: '2027-01-03', inMonth: false });
		// February 2027 starts on a Monday: four weeks exactly.
		expect(monthDays('2027-02')).toHaveLength(28);
	});
});
