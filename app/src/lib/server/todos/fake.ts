import type { TodoChange } from '#lib/todos.ts';
import { addDays, dayKey, type DayKey } from '#lib/time.ts';
import { now } from '../now.ts';
import type { TodosSource } from './backend.ts';
import { toOperation, toTodos, withOperations, type BackendTodo } from './from-backend.ts';

// Sample To-dos kept in memory, due relative to today, so ticking off, skipping and adding can be tried without the
// backend. A few repeat, and one has just been done. Changes are worked out as the backend would, and reset when the
// app restarts.

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const weekday = (date: DayKey) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
const dayOfMonth = (date: DayKey) => Number(date.slice(8));

let nextId = 1;
function todo(text: string, inDays: number | null, fields: Partial<BackendTodo> = {}): BackendTodo {
	return {
		id: `sample-todo-${nextId++}`,
		text,
		due: inDays === null ? null : addDays(dayKey(now()), inDays),
		repeat: null,
		ticked_off: false,
		ticked_off_at: null,
		done_occurrence: null,
		done_at: null,
		removed: false,
		seq: 0,
		...fields
	};
}

const today = dayKey(now());
const tomorrow = addDays(today, 1);
const kettle = addDays(today, 4);
const nth = Math.ceil(dayOfMonth(kettle) / 7);
let todos: BackendTodo[] = [
	todo('Renew the car insurance', -3),
	todo('Enter meter readings', 0, { repeat: `FREQ=MONTHLY;BYMONTHDAY=${dayOfMonth(today)}` }),
	todo('Return library books', 0),
	// Done just now: done today, then due again in two weeks.
	todo('Water the plants', 14, {
		repeat: `FREQ=WEEKLY;INTERVAL=2;BYDAY=${weekday(today)}`,
		done_occurrence: today,
		done_at: now().toISOString()
	}),
	todo('Pay the window cleaner', 1),
	todo('Put the bins out', 1, { repeat: `FREQ=WEEKLY;BYDAY=${weekday(tomorrow)}` }),
	todo('Book Leo’s dentist check-up', 4),
	todo('Descale the kettle', 4, { repeat: `FREQ=MONTHLY;BYDAY=${nth > 4 ? -1 : nth}${weekday(kettle)}` }),
	todo('Clean the oven', null)
];

export const fakeTodos: TodosSource = {
	async list() {
		return toTodos(todos, now(), dayKey(now()));
	},
	async apply(change: TodoChange) {
		todos = withOperations(todos, [toOperation(change)], dayKey(now()), now().toISOString());
	}
};
