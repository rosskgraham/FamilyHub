import { isPresetRepeat } from '#lib/repeats.ts';
import type { TodoChange, TodoEdit } from '#lib/todos.ts';
import { MAX_TEXT } from '../lists/route.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);
const isDue = (value: unknown): value is string | null => value === null || isDay(value);
const isRepeat = (value: unknown): value is string | null =>
	value === null || (typeof value === 'string' && isPresetRepeat(value));
/** The text trimmed and kept to MAX_TEXT, or null if there's none. */
const textOf = (value: unknown): string | null =>
	typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) || null : null;

/**
 * A To-do change the screen sent, or null if it isn't one: an add with an optional due date and repeat; an edit of
 * the text, date or repeat; a tick, with the occurrence for a repeating To-do; a remove; and for a repeating To-do,
 * Skip this one with its occurrence, or Stop repeating. Anything the backend would turn down is turned down here, so a
 * change queued while it can't be reached is never one it refuses later (AB#122): a repeat is one of the presets, in
 * the backend's spelling, and only with a date.
 */
export function parseTodoChange(body: unknown): TodoChange | null {
	if (typeof body !== 'object' || body === null) return null;
	const b = body as Record<string, unknown>;
	if (b.action === 'add') {
		const text = textOf(b.text);
		const repeat = b.repeat ?? null;
		if (!text || !isDue(b.due) || !isRepeat(repeat) || (repeat && !b.due)) return null;
		return { action: 'add', text, due: b.due, ...(repeat ? { repeat } : {}) };
	}
	if (typeof b.id !== 'string') return null;
	if (b.action === 'edit') return parseEdit(b.id, b);
	if (b.action === 'tick' && typeof b.tickedOff === 'boolean') {
		if (b.occurrence !== undefined && !isDay(b.occurrence)) return null;
		return { action: 'tick', id: b.id, tickedOff: b.tickedOff, ...(b.occurrence ? { occurrence: b.occurrence } : {}) };
	}
	if (b.action === 'skip' && isDay(b.occurrence)) return { action: 'skip', id: b.id, occurrence: b.occurrence };
	if (b.action === 'stop-repeating') return { action: 'stop-repeating', id: b.id };
	if (b.action === 'remove') return { action: 'remove', id: b.id };
	return null;
}

/** An edit changes at least one of the text, date and repeat, and never leaves a repeat it sends without a date. */
function parseEdit(id: string, b: Record<string, unknown>): TodoChange | null {
	const edit: TodoEdit = {};
	if ('text' in b) {
		const text = textOf(b.text);
		if (!text) return null;
		edit.text = text;
	}
	if ('due' in b) {
		if (!isDue(b.due)) return null;
		edit.due = b.due;
	}
	if ('repeat' in b) {
		if (!isRepeat(b.repeat)) return null;
		edit.repeat = b.repeat;
	}
	if (!Object.keys(edit).length || (edit.repeat && edit.due === null)) return null;
	return { action: 'edit', id, ...edit };
}
