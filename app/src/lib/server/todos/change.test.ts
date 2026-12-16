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
			{ action: 'add', text: 'Clean the oven', due: null, repeat: null },
			{ action: 'add', text: 'Clean the oven', due: null }
		],
		[
			{ action: 'add', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' },
			{ action: 'add', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' }
		],
		[
			{ action: 'edit', id: 't1', text: ' Change the water filter ' },
			{ action: 'edit', id: 't1', text: 'Change the water filter' }
		],
		[
			{ action: 'edit', id: 't1', due: '2026-12-09', repeat: 'FREQ=WEEKLY;BYDAY=WE' },
			{ action: 'edit', id: 't1', due: '2026-12-09', repeat: 'FREQ=WEEKLY;BYDAY=WE' }
		],
		[
			{ action: 'edit', id: 't1', repeat: 'FREQ=DAILY' },
			{ action: 'edit', id: 't1', repeat: 'FREQ=DAILY' }
		],
		[
			{ action: 'edit', id: 't1', due: null, repeat: null },
			{ action: 'edit', id: 't1', due: null, repeat: null }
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

	it('keeps an added or edited To-do to 200 characters', () => {
		expect(parseTodoChange({ action: 'add', text: 'x'.repeat(300), due: null })).toMatchObject({
			text: 'x'.repeat(200)
		});
		expect(parseTodoChange({ action: 'edit', id: 't1', text: 'x'.repeat(300) })).toMatchObject({
			text: 'x'.repeat(200)
		});
	});

	it.each([
		['nothing', null],
		['a blank To-do', { action: 'add', text: '  ', due: null }],
		['an add without a due date', { action: 'add', text: 'Clean the oven' }],
		['a due date that isn’t a day', { action: 'add', text: 'Clean the oven', due: 'tomorrow' }],
		['an add with a repeat but no date', { action: 'add', text: 'Clean the oven', due: null, repeat: 'FREQ=DAILY' }],
		[
			'an add with a repeat that isn’t a preset',
			{ action: 'add', text: 'Clean the oven', due: '2026-12-07', repeat: 'FREQ=HOURLY' }
		],
		[
			'an add with a preset not in the backend’s spelling',
			{ action: 'add', text: 'Clean the oven', due: '2026-12-07', repeat: 'FREQ=WEEKLY;BYDAY=TH,MO' }
		],
		['an add with a repeat that isn’t text', { action: 'add', text: 'Clean the oven', due: '2026-12-07', repeat: 7 }],
		['an edit without an id', { action: 'edit', text: 'Clean the oven' }],
		['an edit that changes nothing', { action: 'edit', id: 't1' }],
		['an edit to blank text', { action: 'edit', id: 't1', text: '  ' }],
		['an edit to text that isn’t text', { action: 'edit', id: 't1', text: 7 }],
		['an edit to a date that isn’t a day', { action: 'edit', id: 't1', due: '7 December' }],
		[
			'an edit to a repeat that isn’t a preset',
			{ action: 'edit', id: 't1', repeat: 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=30' }
		],
		['an edit taking the date off and keeping a repeat', { action: 'edit', id: 't1', due: null, repeat: 'FREQ=DAILY' }],
		['a tick without tickedOff', { action: 'tick', id: 't1' }],
		['a tick for an occurrence that isn’t a day', { action: 'tick', id: 't1', tickedOff: true, occurrence: 'today' }],
		['a skip without its occurrence', { action: 'skip', id: 't1' }],
		['a stop repeating without an id', { action: 'stop-repeating' }],
		['a remove without an id', { action: 'remove' }]
	])('turns down %s', (_, body) => {
		expect(parseTodoChange(body)).toBeNull();
	});
});
