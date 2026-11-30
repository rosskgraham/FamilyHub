import { describe, expect, it } from 'vitest';
import { parseTodoChange } from './change.ts';

describe('parseTodoChange', () => {
	it.each([
		[
			{ action: 'add', text: ' Book the MOT ', due: '2026-11-20' },
			{ action: 'add', text: 'Book the MOT', due: '2026-11-20' }
		],
		[
			{ action: 'add', text: 'Clean the oven', due: null },
			{ action: 'add', text: 'Clean the oven', due: null }
		],
		[
			{ action: 'tick', id: 't1', tickedOff: true },
			{ action: 'tick', id: 't1', tickedOff: true }
		],
		[
			{ action: 'tick', id: 't1', tickedOff: true, occurrence: '2026-11-27' },
			{ action: 'tick', id: 't1', tickedOff: true, occurrence: '2026-11-27' }
		],
		[
			{ action: 'remove', id: 't1' },
			{ action: 'remove', id: 't1' }
		],
		[
			{ action: 'skip', id: 't1', occurrence: '2026-11-27' },
			{ action: 'skip', id: 't1', occurrence: '2026-11-27' }
		],
		[
			{ action: 'stop-repeating', id: 't1' },
			{ action: 'stop-repeating', id: 't1' }
		]
	])('reads %j', (body, change) => {
		expect(parseTodoChange(body)).toEqual(change);
	});

	it('keeps an added To-do to 200 characters', () => {
		expect(parseTodoChange({ action: 'add', text: 'x'.repeat(300), due: null })).toMatchObject({
			text: 'x'.repeat(200)
		});
	});

	it.each([
		['nothing', null],
		['a blank To-do', { action: 'add', text: '  ', due: null }],
		['an add without a due date', { action: 'add', text: 'Clean the oven' }],
		['a due date that isn’t a day', { action: 'add', text: 'Clean the oven', due: 'tomorrow' }],
		['a tick without tickedOff', { action: 'tick', id: 't1' }],
		['a tick for an occurrence that isn’t a day', { action: 'tick', id: 't1', tickedOff: true, occurrence: 'today' }],
		['a skip without its occurrence', { action: 'skip', id: 't1' }],
		['a stop repeating without an id', { action: 'stop-repeating' }],
		['a remove without an id', { action: 'remove' }]
	])('turns down %s', (_, body) => {
		expect(parseTodoChange(body)).toBeNull();
	});
});
