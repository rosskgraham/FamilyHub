// To-dos: the Household's one-off and repeating jobs, kept in the family app's backend (AB#121), so the wall and the
// phones show the same list. A repeating To-do shows once, at its current date, with its repeat in words; ticking it off
// shows that occurrence done for 10 minutes, then the To-do at its next date.
import type { Item, ListStatus } from './lists.ts';
import { addDays, formatDayMonth, formatWeekday, type DayKey } from './time.ts';

/** What adding a To-do at the Hub takes: its text, and a date and a repeat if it has them (AB#122). */
export type TodoAddition = { text: string; due: DayKey | null; repeat?: string | null };

/**
 * What changed of a To-do edited at the Hub (AB#122): only what's sent changes. A due date or repeat of null takes it
 * off, as edit_todo does at the backend.
 */
export type TodoEdit = { text?: string; due?: DayKey | null; repeat?: string | null };

export type Todo = Item<TodoAddition> & {
	/** Its repeat, as an RRULE, or null for a one-off (AB#119). */
	repeat: string | null;
	/** The repeat in words, such as "Every week on Friday". */
	repeatWords: string | null;
	/** Where a repeating To-do would go if this occurrence were skipped, for Skip this one's "Next: Friday 4 December". */
	next: DayKey | null;
};

export type TodosStatus = ListStatus;

/**
 * What the screen asks the server to change. A repeating To-do's tick and skip carry the date the screen showed, so a
 * tick at the wall and one on a phone for the same occurrence don't move it on twice.
 */
export type TodoChange =
	| ({ action: 'add' } & TodoAddition)
	| ({ action: 'edit'; id: string } & TodoEdit)
	| { action: 'tick'; id: string; tickedOff: boolean; occurrence?: DayKey }
	| { action: 'remove'; id: string }
	/** Skip this one: moves a repeating To-do to its next date without counting it done. */
	| { action: 'skip'; id: string; occurrence: DayKey }
	/** Stop repeating: takes a repeating To-do off for good. */
	| { action: 'stop-repeating'; id: string };

/** Sooner due dates first, and no date last. */
export function compareDue(a: DayKey | null, b: DayKey | null): number {
	if (a === b) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	return a.localeCompare(b);
}

const byDue = (a: Todo, b: Todo) => compareDue(a.due, b.due);

/** To-dos due today or before, overdue first. One just ticked off stays, so it can be unticked. */
export function dueBy(todos: Todo[], today: DayKey): Todo[] {
	return todos.filter((t) => t.due !== null && t.due <= today).sort(byDue);
}

/**
 * For the Today view: what's due today or before, overdue first, then the To-dos with no date, in the list's order.
 * Those are free for anyone to pick up, so they show too, after what's due. Later dates wait for the To-dos Section.
 */
export function forToday(todos: Todo[], today: DayKey): Todo[] {
	return [...dueBy(todos, today), ...todos.filter((t) => t.due === null)];
}

function daysBetween(from: DayKey, to: DayKey): number {
	return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/** "Today", "Tomorrow", or how late a To-do is, such as "3 days late". */
export function lateness(due: DayKey, today: DayKey): string {
	const late = daysBetween(due, today);
	if (late === 0) return 'Today';
	if (late === -1) return 'Tomorrow';
	if (late < 0) return `${formatWeekday(due, 'long')} ${formatDayMonth(due)}`;
	return `${late} ${late === 1 ? 'day' : 'days'} late`;
}

export interface TodoGroup {
	title: string;
	todos: Todo[];
}

/** For the To-dos Section: overdue, today, tomorrow, each later day, then To-dos with no date. */
export function groupTodos(todos: Todo[], today: DayKey): TodoGroup[] {
	const groups = new Map<string, Todo[]>();
	const put = (title: string, todo: Todo) => groups.set(title, [...(groups.get(title) ?? []), todo]);
	const tomorrow = addDays(today, 1);
	const dated = todos.filter((t) => t.due !== null).sort(byDue);
	for (const t of dated) {
		if (t.due! < today) put('Overdue', t);
		else if (t.due === today) put('Today', t);
		else if (t.due === tomorrow) put('Tomorrow', t);
		else put(`${formatWeekday(t.due!, 'long')} ${formatDayMonth(t.due!)}`, t);
	}
	for (const t of todos.filter((t) => t.due === null)) put('No date', t);
	return [...groups].map(([title, todos]) => ({ title, todos }));
}

/** When a To-do is due, as under the title of a repeating To-do's long press (board G): "due today", "3 days late". */
export function dueWords(due: DayKey, today: DayKey): string {
	const said = lateness(due, today);
	if (said === 'Today' || said === 'Tomorrow') return `due ${said.toLowerCase()}`;
	return said.endsWith('late') ? said : `due ${said}`;
}
