import type { TodoChange } from '#lib/todos.ts';
import { MAX_TEXT } from '../lists/route.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);

/**
 * A To-do change the screen sent, or null if it isn't one: an add with an optional due date; a tick, with the
 * occurrence for a repeating To-do; a remove; and for a repeating To-do, Skip this one with its occurrence, or Stop
 * repeating.
 */
export function parseTodoChange(body: unknown): TodoChange | null {
	if (typeof body !== 'object' || body === null) return null;
	const b = body as Record<string, unknown>;
	if (b.action === 'add' && typeof b.text === 'string') {
		if (b.due !== null && !isDay(b.due)) return null;
		const text = b.text.trim().slice(0, MAX_TEXT);
		return text ? { action: 'add', text, due: b.due } : null;
	}
	if (typeof b.id !== 'string') return null;
	if (b.action === 'tick' && typeof b.tickedOff === 'boolean') {
		if (b.occurrence !== undefined && !isDay(b.occurrence)) return null;
		return { action: 'tick', id: b.id, tickedOff: b.tickedOff, ...(b.occurrence ? { occurrence: b.occurrence } : {}) };
	}
	if (b.action === 'skip' && isDay(b.occurrence)) return { action: 'skip', id: b.id, occurrence: b.occurrence };
	if (b.action === 'stop-repeating') return { action: 'stop-repeating', id: b.id };
	if (b.action === 'remove') return { action: 'remove', id: b.id };
	return null;
}
