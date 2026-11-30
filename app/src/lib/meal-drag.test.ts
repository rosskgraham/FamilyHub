import { describe, expect, it } from 'vitest';
import { dropMeal, hoverPreview, withPending } from './meal-drag.ts';
import type { Meal, PlanDay } from './meals.ts';

const meal = (name: string): Meal => ({
	id: name.toLowerCase().replace(/ /g, '-'),
	name,
	ingredients: [],
	saving: false
});
const meals = ['Chilli con carne', 'Fish pie', 'Lasagne'].map(meal);
// Friday 30 October has Chilli con carne, Saturday nothing, Monday Fish pie.
const FRIDAY = '2026-10-30';
const SATURDAY = '2026-10-31';
const MONDAY = '2026-11-02';
const plan: PlanDay[] = [
	{ date: FRIDAY, mealId: 'chilli-con-carne' },
	{ date: SATURDAY, mealId: null },
	{ date: MONDAY, mealId: 'fish-pie' }
];

describe('dropping a saved meal from the grid', () => {
	it('on an empty day plans it, says so, and undoes by clearing the day', () => {
		expect(dropMeal({ kind: 'meal', mealId: 'lasagne' }, { kind: 'day', date: SATURDAY }, plan, meals)).toEqual({
			changes: [{ action: 'plan', date: SATURDAY, mealId: 'lasagne' }],
			undo: [{ action: 'unplan', date: SATURDAY }],
			note: 'Lasagne planned for Saturday',
			flash: SATURDAY
		});
	});

	it('on a day with no plan entry at all is the same as an empty day', () => {
		const tuesday = '2026-11-03';
		expect(dropMeal({ kind: 'meal', mealId: 'lasagne' }, { kind: 'day', date: tuesday }, plan, meals)?.undo).toEqual([
			{ action: 'unplan', date: tuesday }
		]);
	});

	it('on a planned day replaces its meal, says what it replaced, and undoes by putting it back', () => {
		expect(dropMeal({ kind: 'meal', mealId: 'lasagne' }, { kind: 'day', date: MONDAY }, plan, meals)).toEqual({
			changes: [{ action: 'plan', date: MONDAY, mealId: 'lasagne' }],
			undo: [{ action: 'plan', date: MONDAY, mealId: 'fish-pie' }],
			note: 'Lasagne for Monday, instead of Fish pie',
			flash: MONDAY
		});
	});

	it('on the day it’s already planned for changes nothing', () => {
		expect(dropMeal({ kind: 'meal', mealId: 'fish-pie' }, { kind: 'day', date: MONDAY }, plan, meals)).toBeNull();
	});

	it('anywhere that isn’t a day, or cancelled, changes nothing', () => {
		const lasagne = { kind: 'meal', mealId: 'lasagne' } as const;
		expect(dropMeal(lasagne, { kind: 'outside' }, plan, meals)).toBeNull();
		expect(dropMeal(lasagne, { kind: 'week' }, plan, meals)).toBeNull();
		expect(dropMeal(lasagne, null, plan, meals)).toBeNull();
	});

	it('that has since been removed changes nothing', () => {
		expect(dropMeal({ kind: 'meal', mealId: 'gone' }, { kind: 'day', date: SATURDAY }, plan, meals)).toBeNull();
	});
});

describe('dropping a day’s meal', () => {
	const friday = { kind: 'day', date: FRIDAY } as const;

	it('on an empty day moves it: plans that day, clears the first, and undo puts both back', () => {
		expect(dropMeal(friday, { kind: 'day', date: SATURDAY }, plan, meals)).toEqual({
			changes: [
				{ action: 'plan', date: SATURDAY, mealId: 'chilli-con-carne' },
				{ action: 'unplan', date: FRIDAY }
			],
			undo: [
				{ action: 'unplan', date: SATURDAY },
				{ action: 'plan', date: FRIDAY, mealId: 'chilli-con-carne' }
			],
			note: 'Chilli con carne moved to Saturday',
			flash: SATURDAY
		});
	});

	it('on a planned day replaces that meal, says so, and undo puts both meals back', () => {
		expect(dropMeal(friday, { kind: 'day', date: MONDAY }, plan, meals)).toEqual({
			changes: [
				{ action: 'plan', date: MONDAY, mealId: 'chilli-con-carne' },
				{ action: 'unplan', date: FRIDAY }
			],
			undo: [
				{ action: 'plan', date: MONDAY, mealId: 'fish-pie' },
				{ action: 'plan', date: FRIDAY, mealId: 'chilli-con-carne' }
			],
			note: 'Chilli con carne moved to Monday, instead of Fish pie',
			flash: MONDAY
		});
	});

	it('on a day with the same meal only clears the first day', () => {
		const twice = plan.map((day) => (day.date === SATURDAY ? { ...day, mealId: 'chilli-con-carne' } : day));
		expect(dropMeal(friday, { kind: 'day', date: SATURDAY }, twice, meals)).toEqual({
			changes: [{ action: 'unplan', date: FRIDAY }],
			undo: [{ action: 'plan', date: FRIDAY, mealId: 'chilli-con-carne' }],
			note: 'Chilli con carne moved to Saturday',
			flash: SATURDAY
		});
	});

	it('back on its own day changes nothing', () => {
		expect(dropMeal(friday, { kind: 'day', date: FRIDAY }, plan, meals)).toBeNull();
	});

	it('outside the week clears the day, and undo plans it again', () => {
		expect(dropMeal(friday, { kind: 'outside' }, plan, meals)).toEqual({
			changes: [{ action: 'unplan', date: FRIDAY }],
			undo: [{ action: 'plan', date: FRIDAY, mealId: 'chilli-con-carne' }],
			note: 'Cleared Friday',
			flash: null
		});
	});

	it('on the week but not a day, or cancelled, changes nothing', () => {
		expect(dropMeal(friday, { kind: 'week' }, plan, meals)).toBeNull();
		expect(dropMeal(friday, null, plan, meals)).toBeNull();
	});

	it('from a day with nothing planned changes nothing', () => {
		expect(dropMeal({ kind: 'day', date: SATURDAY }, { kind: 'outside' }, plan, meals)).toBeNull();
	});
});

describe('the day under the pointer', () => {
	it('shows the meal it would get, and what it would replace', () => {
		const lasagne = { kind: 'meal', mealId: 'lasagne' } as const;
		expect(hoverPreview(lasagne, SATURDAY, plan, meals)).toEqual({ name: 'Lasagne', instead: null });
		expect(hoverPreview(lasagne, MONDAY, plan, meals)).toEqual({ name: 'Lasagne', instead: 'Fish pie' });
		expect(hoverPreview({ kind: 'day', date: FRIDAY }, MONDAY, plan, meals)).toEqual({
			name: 'Chilli con carne',
			instead: 'Fish pie'
		});
	});

	it('shows nothing for the day a meal came from, or a meal already planned there', () => {
		expect(hoverPreview({ kind: 'day', date: FRIDAY }, FRIDAY, plan, meals)).toBeNull();
		expect(hoverPreview({ kind: 'meal', mealId: 'fish-pie' }, MONDAY, plan, meals)).toBeNull();
	});
});

describe('changes waiting to be sent', () => {
	it('show over the plan straight away, adding days it didn’t have', () => {
		const shown = withPending(plan, [
			{ action: 'plan', date: SATURDAY, mealId: 'lasagne' },
			{ action: 'unplan', date: FRIDAY },
			{ action: 'plan', date: '2026-11-03', mealId: 'fish-pie' }
		]);
		expect(shown).toEqual([
			{ date: FRIDAY, mealId: null },
			{ date: SATURDAY, mealId: 'lasagne' },
			{ date: MONDAY, mealId: 'fish-pie' },
			{ date: '2026-11-03', mealId: 'fish-pie' }
		]);
	});

	it('leave the plan as it is when there are none', () => {
		expect(withPending(plan, [])).toBe(plan);
	});
});
