// The panel + Add to-do and Edit open at the Hub (AB#122, mockup board H): the text, Date and Repeat. It works as the
// family app's TodoSheet.svelte does: a repeat needs a date, so picking one sets today if there's none, and No date
// stops the repeat; a new date moves the repeat with it; a weekly repeat keeps at least one day; and a repeat set on a
// phone that isn't one of the date's presets stays offered. Add sends it all; Save sends only what changed.
import {
	describeRepeat,
	everyOf,
	everyRepeat,
	formatRepeat,
	presets,
	repeatFor,
	weeklyDays,
	WEEKDAYS,
	withDays,
	type Every,
	type Preset,
	type Weekday
} from './repeats.ts';
import type { Todo, TodoChange, TodoEdit } from './todos.ts';
import { addDays, weekday, type DayKey } from './time.ts';

/** What the panel holds: the text as typed, and the date and repeat picked. */
export interface PanelFields {
	text: string;
	due: DayKey | null;
	repeat: string | null;
}

/**
 * The repeats to pick from, worded from the date. A repeat that isn't one of them, but not weekly or every N days,
 * weeks or months (which have rows of their own), comes second.
 */
export function repeatChoices(from: DayKey, repeat: string | null): Preset[] {
	const offered = presets(from);
	if (repeat && !weeklyDays(repeat) && !everyOf(repeat) && !offered.some((preset) => preset.repeat === repeat)) {
		offered.splice(1, 0, { label: describeRepeat(repeat, from), repeat });
	}
	return offered;
}

/** A repeat picked: with no date, it counts from today. */
export function pickRepeat(fields: PanelFields, repeat: string | null, today: DayKey): PanelFields {
	return { ...fields, repeat, due: repeat && !fields.due ? today : fields.due };
}

/** Every N days, weeks or months picked (AB#171), from the date, or today with none. */
export function pickEvery(fields: PanelFields, every: Every, today: DayKey): PanelFields {
	return pickRepeat(fields, everyRepeat(every, fields.due ?? today), today);
}

/** A date picked, or No date: the repeat moves to the new date, or stops with no date. */
export function pickDate(fields: PanelFields, due: DayKey | null): PanelFields {
	const repeat = !due ? null : fields.repeat && repeatFor(fields.repeat, due);
	return { ...fields, due, repeat };
}

/** A weekly day tapped: on or off, but never the last one. A day tapped on another repeat picks weekly on that day. */
export function toggleDay(fields: PanelFields, day: Weekday, today: DayKey): PanelFields {
	const from = fields.due ?? today;
	const days = weeklyDays(fields.repeat) ?? [];
	const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
	if (!next.length) return fields;
	const weekly = formatRepeat({ kind: 'weekly', days: [WEEKDAYS[weekday(from)]!] });
	return pickRepeat(fields, withDays(weekly, next), today);
}

/**
 * What Add or Save sends: an add with the text, and the date and repeat when set; or an edit with only what changed.
 * Null for no text, or an edit that changes nothing.
 */
export function changeFor(todo: Todo | null, fields: PanelFields): TodoChange | null {
	const text = fields.text.trim();
	if (!text) return null;
	if (!todo) return { action: 'add', text, due: fields.due, ...(fields.repeat ? { repeat: fields.repeat } : {}) };
	const edit: TodoEdit = {};
	if (text !== todo.text) edit.text = text;
	if (fields.due !== todo.due) edit.due = fields.due;
	if (fields.repeat !== todo.repeat) edit.repeat = fields.repeat;
	return Object.keys(edit).length ? { action: 'edit', id: todo.id, ...edit } : null;
}

/** A month as YYYY-MM. */
export type Month = string;

/** The month the calendar opens on: the To-do's, or this one. */
export function monthOf(due: DayKey | null, today: DayKey): Month {
	return (due ?? today).slice(0, 7);
}

export function shiftMonth(month: Month, by: number): Month {
	const [year, m] = month.split('-').map(Number) as [number, number];
	const moved = new Date(Date.UTC(year, m - 1 + by, 1));
	return moved.toISOString().slice(0, 7);
}

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** "December 2026". */
export function monthTitle(month: Month): string {
	const [year, m] = month.split('-').map(Number) as [number, number];
	return `${MONTHS[m - 1]} ${year}`;
}

/** The month's days in whole weeks, Monday first, with the days of the months either side to fill them. */
export function monthDays(month: Month): { date: DayKey; inMonth: boolean }[] {
	const first = `${month}-01`;
	const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
	const days = [];
	for (let date = addDays(first, -weekday(first)); date <= addDays(last, 6 - weekday(last)); date = addDays(date, 1)) {
		days.push({ date, inMonth: date.startsWith(month) });
	}
	return days;
}
