// Dragging meals onto, between and off days to plan them (AB#136, design/mockups/meal-drag): what a drop does, as the
// existing plan and unplan changes, what the note says, and the changes that undo it. The Meals page does the pointer
// work; this only decides.
import { dinnerOn, type Meal, type MealChange, type PlanDay } from './meals.ts';
import { formatWeekday } from './time.ts';

/** What's picked up: a saved meal from the grid, or a day's meal from the week. */
export type DragSource = { kind: 'meal'; mealId: string } | { kind: 'day'; date: string };

/**
 * Where it's let go: on a day, on the week but not a day (between days, its heading), or anywhere outside the week.
 * Null for a cancelled drag.
 */
export type DropTarget = { kind: 'day'; date: string } | { kind: 'week' } | { kind: 'outside' } | null;

export interface Drop {
	/** Sent in order: the plan of the day it lands on first, so a move never leaves the meal on no day. */
	changes: MealChange[];
	/** Puts every day it changed back as it was. */
	undo: MealChange[];
	/** "Lasagne planned for Saturday". */
	note: string;
	/** The day it landed on, to flash, or null for a clear. */
	flash: string | null;
}

const weekday = (date: string) => formatWeekday(date, 'long');

/** What puts a day back to the meal it has now, or to nothing planned. */
function restore(date: string, was: Meal | null): MealChange {
	return was ? { action: 'plan', date, mealId: was.id } : { action: 'unplan', date };
}

/** The meal being dragged, if it's still there. */
function dragged(source: DragSource, plan: PlanDay[], meals: Meal[]): Meal | null {
	if (source.kind === 'day') return dinnerOn(source.date, plan, meals);
	return meals.find((meal) => meal.id === source.mealId) ?? null;
}

/** What letting go there does, or null if it changes nothing. */
export function dropMeal(source: DragSource, target: DropTarget, plan: PlanDay[], meals: Meal[]): Drop | null {
	const meal = dragged(source, plan, meals);
	if (!meal || !target || target.kind === 'week') return null;

	if (target.kind === 'outside') {
		// Only a day's meal clears its day; a saved meal let go off the week goes back.
		if (source.kind !== 'day') return null;
		return {
			changes: [{ action: 'unplan', date: source.date }],
			undo: [restore(source.date, meal)],
			note: `Cleared ${weekday(source.date)}`,
			flash: null
		};
	}

	const { date } = target;
	if (source.kind === 'day' && source.date === date) return null;
	const was = dinnerOn(date, plan, meals);
	const same = was?.id === meal.id;
	const instead = was && !same ? `, instead of ${was.name}` : '';

	if (source.kind === 'meal') {
		if (same) return null;
		return {
			changes: [{ action: 'plan', date, mealId: meal.id }],
			undo: [restore(date, was)],
			note: was ? `${meal.name} for ${weekday(date)}${instead}` : `${meal.name} planned for ${weekday(date)}`,
			flash: date
		};
	}

	return {
		changes: [
			...(same ? [] : [{ action: 'plan', date, mealId: meal.id } as const]),
			{ action: 'unplan', date: source.date }
		],
		undo: [...(same ? [] : [restore(date, was)]), restore(source.date, meal)],
		note: `${meal.name} moved to ${weekday(date)}${instead}`,
		flash: date
	};
}

/**
 * What the day under the pointer shows: the meal it would get, and the one it would replace. Null where a drop would
 * change nothing, such as the day the meal came from.
 */
export function hoverPreview(
	source: DragSource,
	date: string,
	plan: PlanDay[],
	meals: Meal[]
): { name: string; instead: string | null } | null {
	if (source.kind === 'day' && source.date === date) return null;
	const meal = dragged(source, plan, meals);
	if (!meal) return null;
	const was = dinnerOn(date, plan, meals);
	if (was?.id === meal.id) return source.kind === 'day' ? { name: meal.name, instead: null } : null;
	return { name: meal.name, instead: was?.name ?? null };
}

/** The plan with changes still being sent shown over it, so a drop shows straight away. */
export function withPending(plan: PlanDay[], pending: MealChange[]): PlanDay[] {
	if (pending.length === 0) return plan;
	const days = new Map(plan.map((day) => [day.date, day.mealId]));
	for (const change of pending) {
		if (change.action === 'plan') days.set(change.date, change.mealId);
		else if (change.action === 'unplan') days.set(change.date, null);
	}
	return [...days].map(([date, mealId]) => ({ date, mealId }));
}
