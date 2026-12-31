import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRunning, FakeTodos } from './fakes.ts';
import Problem from './Problem.svelte';
import Refused from './Refused.svelte';
import Regulars from './Regulars.svelte';
import Running from './Running.svelte';
import { RunningBoard } from './running.svelte.ts';
import Shopping from './Shopping.svelte';
import { ShoppingList, SignedOut, type ServerItem } from './shopping.svelte.ts';
import SignIn from './SignIn.svelte';
import Tabs from './Tabs.svelte';
import Todos from './Todos.svelte';
import TodoSheet from './TodoSheet.svelte';
import { TodoList } from './todos.svelte.ts';

// The text as read out: what's hidden from screen readers, such as the band behind a swipe, is left out.
const text = (html: string) =>
	html
		.replace(/<span[^>]*aria-hidden="true"[^>]*>[^<]*<\/span>/g, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
const noop = () => {};

describe('the screens', () => {
	it('A: sign in, with the logo', () => {
		const { body } = render(SignIn, { props: { onsignin: noop } });

		expect(body).toContain('src="/logo.svg"');
		expect(text(body)).toContain('FamilyHub');
		expect(text(body)).toContain('Sign in with Google');
		expect(text(body)).toContain('Use your own Google account.');
	});

	it('B: not this account, saying which, and nothing about the Household', () => {
		const { body } = render(Refused, { props: { email: 'someone@gmail.com', onanother: noop } });

		expect(text(body)).toContain("someone@gmail.com isn't one of the Household's accounts.");
		expect(text(body)).toContain('Use another account');
		expect(text(body)).not.toContain('Shopping');
	});

	it('a problem, with Try again when it can be retried', () => {
		expect(text(render(Problem, { props: { message: 'No signal', onretry: noop } }).body)).toContain('Try again');
		expect(text(render(Problem, { props: { message: 'Not set up' } }).body)).not.toContain('Try again');
	});

	it('signing in did not finish, with Sign in again', () => {
		const body = render(Problem, {
			props: { message: "Signing in didn't finish.", retry: 'Sign in again', onretry: noop }
		}).body;

		expect(text(body)).toContain("Signing in didn't finish.");
		expect(text(body)).toContain('Sign in again');
	});
});

function item(id: string, text: string, addedSeq: number, tickedOff = false): ServerItem {
	return {
		id,
		text,
		ticked_off: tickedOff,
		ticked_off_at: tickedOff ? new Date().toISOString() : null,
		removed: false,
		seq: addedSeq,
		added_seq: addedSeq
	};
}

async function shopping(...items: ServerItem[]) {
	const list = new ShoppingList(
		{ send: async () => {}, changes: async () => ({ items, seq: items.length }), regulars: async () => [] },
		{}
	);
	await list.load();
	list.stop();
	return list;
}

const signedIn = { firstName: 'Ross', initial: 'R', onsignout: noop, onsignin: noop };

/** A list whose sends fail as given, with one change made and waiting. */
async function waiting(error: Error) {
	const list = new ShoppingList(
		{
			send: async () => {
				throw error;
			},
			changes: async () => ({ items: [item('1', 'Milk', 1), item('2', 'Eggs', 2)], seq: 2 }),
			regulars: async () => []
		},
		{}
	);
	await list.load();
	list.toggle('1');
	await new Promise((resolve) => setTimeout(resolve, 0));
	list.stop();
	return list;
}

describe('the Shopping list screens', () => {
	it('C: items to get newest first, then those ticked off, struck through, and how many to get', async () => {
		const list = await shopping(item('1', 'Milk', 1), item('2', 'Wholemeal bread', 2, true), item('3', 'Eggs', 3));
		const body = render(Shopping, { props: { list, ...signedIn } }).body;

		expect(text(body)).toMatch(/Shopping 2 to get Newest first R Eggs Milk ✓ Wholemeal bread Regulars Add/);
		expect(body).toMatch(/<li class="[^"]*done[^"]*">.*Wholemeal bread/s);
		expect(body).toContain('aria-checked="true"');
		expect(body).toContain('placeholder="Add an item"');
	});

	it('H: nothing to get', async () => {
		const body = render(Shopping, { props: { list: await shopping(), ...signedIn } }).body;

		expect(text(body)).toContain('Nothing to get');
		expect(text(body)).toContain('All done Add something with the box below.');
	});

	it('E: an item being changed is a text field in its row, with no sheet', async () => {
		const list = await shopping(item('1', 'Washing-up liquid', 1), item('2', 'Milk', 2));
		const body = render(Shopping, { props: { list, ...signedIn, editing: '1' } }).body;

		expect(body).toMatch(/<input[^>]*aria-label="Change Washing-up liquid"[^>]*value="Washing-up liquid"/);
		expect(body).toMatch(/<input[^>]*enterkeyhint="done"/);
		expect(text(body)).not.toContain('Change item');
		expect(text(body)).not.toContain('Save');
		expect(body).toMatch(/<button class="text[^"]*">Milk<\/button>/);
	});

	it('J: each item has a Remove band behind it, for swiping, and no remove button', async () => {
		const list = await shopping(item('1', 'Milk', 1), item('2', 'Eggs', 2));
		const body = render(Shopping, { props: { list, ...signedIn } }).body;

		expect(body.match(/class="band[^"]*" aria-hidden="true">Remove</g)).toHaveLength(2);
		expect(body.match(/data-slide/g)).toHaveLength(2);
	});

	it('Undo after removing an item', async () => {
		const list = await shopping(item('1', 'Lunchbox snacks', 1), item('2', 'Milk', 2));
		list.remove('1');
		const body = render(Shopping, { props: { list, ...signedIn } }).body;
		list.undo();

		expect(text(body)).toContain('Lunchbox snacks removed Undo');
		expect(text(body)).not.toMatch(/Milk.*Lunchbox snacks removed.*Lunchbox snacks/);
	});

	it('I: the circle, with Sign out once it is tapped', async () => {
		const list = await shopping();
		const closed = render(Shopping, { props: { list, ...signedIn } }).body;
		const open = render(Shopping, { props: { list, ...signedIn, menuOpen: true } }).body;

		expect(closed).toContain('aria-label="Signed in as Ross"');
		expect(text(closed)).not.toContain('Sign out');
		expect(text(open)).toContain('Signed in as Ross Sign out');
	});
});

describe('with no signal, or sign-in run out (AB#58)', () => {
	it('F: a banner saying no signal and how many changes will send, and each waiting item marked', async () => {
		const list = await waiting(new TypeError('Failed to fetch'));
		const body = render(Shopping, { props: { list, ...signedIn } }).body;

		expect(text(body)).toContain("No signal 1 change will send when you're back online.");
		expect(text(body)).toMatch(/Eggs ✓ Milk ◷ waiting/);
		expect(text(body).match(/waiting/g)).toHaveLength(1);
	});

	it('F with nothing waiting: the list as it was last seen', async () => {
		const list = await shopping(item('1', 'Milk', 1));
		list.reach = 'offline';
		const body = render(Shopping, { props: { list, ...signedIn } }).body;

		expect(text(body)).toContain('No signal This is the list as it was last seen.');
	});

	it('G: a banner asking to sign in again, saying changes are kept', async () => {
		const list = await waiting(new SignedOut());
		const body = render(Shopping, { props: { list, ...signedIn } }).body;

		expect(text(body)).toContain('Sign in again Changes are kept until you do. Sign in');
		expect(text(body)).not.toContain('No signal');
	});

	it('no banner while the backend can be reached', async () => {
		const body = render(Shopping, { props: { list: await shopping(item('1', 'Milk', 1)), ...signedIn } }).body;

		expect(text(body)).not.toContain('No signal');
		expect(text(body)).not.toContain('Sign in again');
	});

	it("I: the circle's menu says how many changes haven't sent, when some haven't", async () => {
		const list = await waiting(new TypeError('Failed to fetch'));
		const body = render(Shopping, { props: { list, ...signedIn, menuOpen: true } }).body;

		expect(text(body)).toContain("Signed in as Ross 1 change hasn't sent yet. Signing out loses it. Sign out");
	});
});

describe('sorted for a Shop (AB#86)', () => {
	const aldi = { id: 'aldi', name: 'Aldi', order: ['bananas', 'cheddar', 'milk'], seq: 4 };

	async function sorted(picked: string | null) {
		const items = [item('1', 'Milk', 1), item('2', 'Plasters', 2), item('3', 'Bananas', 3), item('4', 'Jam', 4, true)];
		const list = new ShoppingList(
			{
				send: async () => {},
				changes: async () => ({ items, shops: [aldi, { id: 'lidl', name: 'Lidl', order: [], seq: 5 }], seq: 5 }),
				regulars: async () => []
			},
			{}
		);
		await list.load();
		list.stop();
		list.pick(picked);
		return list;
	}

	it('K: the pill says how the list is sorted, and opens Newest first, each Shop and Add a shop', async () => {
		const list = await sorted(null);
		const closed = render(Shopping, { props: { list, ...signedIn } }).body;
		const open = render(Shopping, { props: { list, ...signedIn, pickerOpen: true } }).body;

		expect(text(closed)).toContain('Shopping 3 to get Newest first');
		expect(text(closed)).not.toContain('Add a shop');
		expect(text(open)).toMatch(/Newest first Aldi Lidl Add a shop/);
		expect(open).toMatch(/aria-checked="true"[^>]*>\s*Newest first/);
	});

	it("L: with a Shop picked, what it hasn't placed comes first, then its walking order, each with a handle", async () => {
		const body = render(Shopping, { props: { list: await sorted('aldi'), ...signedIn } }).body;

		expect(body).toMatch(/class="pill[^"]*picked/);
		expect(text(body)).toMatch(/Not placed yet Plasters In Aldi order Bananas Milk ✓ Jam/);
		expect(body.match(/aria-label="Move [^"]+"/g)).toEqual([
			'aria-label="Move Plasters"',
			'aria-label="Move Bananas"',
			'aria-label="Move Milk"'
		]);
		expect(body.match(/data-drag-row/g)).toHaveLength(3);
		// Only the divider into the Shop's order takes part in a drag (AB#87).
		expect(body).toMatch(/<li class="divider[^"]*" data-drag-divider[^>]*>In Aldi order/);
		expect(body.match(/data-drag-divider/g)).toHaveLength(1);
	});

	it('C with Newest first: no dividers and no handles', async () => {
		const body = render(Shopping, { props: { list: await sorted(null), ...signedIn } }).body;

		expect(text(body)).not.toContain('Not placed yet');
		expect(body).not.toContain('aria-label="Move');
		expect(body).not.toContain('data-drag-row');
	});
});

describe('the To-dos screens (AB#120)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 10, 27, 10, 0));
	});
	afterEach(() => vi.useRealTimers());

	async function todos() {
		const backend = new FakeTodos();
		const add = (todo_id: string, text: string, due?: string, repeat?: string) =>
			backend.elsewhere({ type: 'add_todo', todo_id, text, due, repeat });
		add('t1', 'Renew the car insurance', '2026-11-24');
		add('t2', 'Enter meter readings', '2026-11-26', 'FREQ=MONTHLY;BYMONTHDAY=26');
		add('t3', 'Put the bins out', '2026-11-27', 'FREQ=WEEKLY;BYDAY=FR');
		add('t4', 'Fix the gate latch');
		add('t5', 'Change the water filter', '2026-12-07', 'FREQ=MONTHLY;BYDAY=1MO');
		const list = new TodoList(backend);
		await list.load();
		list.stop();
		return list;
	}

	it('A: Overdue with how late, Today, No date, then each date, with each repeat in words, and the tabs', async () => {
		const list = await todos();
		const body = render(Todos, { props: { list, ...signedIn } }).body;

		expect(text(body)).toBe(
			'To-dos 3 due R Overdue Renew the car insurance 3 days late ' +
				'Enter meter readings Every month on the 26th 1 day late Today Put the bins out Every week on Friday ' +
				'No date Fix the gate latch Mon 7 Dec Change the water filter Every month on the first Monday Add a To-do'
		);
		expect(body).toMatch(/<li class="group[^"]*overdue/);
		expect(body.match(/role="img" aria-label="Repeats"/g)).toHaveLength(3);
	});

	it('nothing to do', async () => {
		const list = new TodoList(new FakeTodos());
		const body = render(Todos, { props: { list, ...signedIn } }).body;

		expect(text(body)).toContain('To-dos Nothing due');
		expect(text(body)).toContain('Nothing to do Add a To-do with the box below.');
	});

	it('B: adding, with the text, then Date and Repeat as rows, and Add', async () => {
		const body = render(Todos, { props: { list: await todos(), ...signedIn, adding: true } }).body;

		expect(body).toContain('role="dialog" aria-label="New To-do"');
		expect(text(body)).toMatch(/New To-do Cancel Date None Repeat Doesn’t repeat Add$/);
		expect(body).toMatch(/<input[^>]*type="date"[^>]*aria-label="Date"/);
	});

	it('changing a To-do: its text, date and repeat, and Save', async () => {
		const body = render(Todos, { props: { list: await todos(), ...signedIn, editing: 't5' } }).body;

		expect(body).toContain('aria-label="Change To-do"');
		expect(body).toMatch(/<input[^>]*aria-label="To-do"[^>]*value="Change the water filter"/);
		expect(text(body)).toMatch(/Date Mon 7 Dec × Repeat Every month on the first Monday Save$/);
	});

	it('C: the repeats, worded from the date, with the days of the week', async () => {
		const list = await todos();
		const body = render(TodoSheet, {
			props: { list, todo: list.find('t5')!, picking: true, onclose: noop }
		}).body;

		expect(text(body)).toBe(
			'Repeat From Mon 7 Dec Back Doesn’t repeat Every day Every week on Monday M T W T F S S ' +
				'Every 2 weeks on Monday Every month on the 7th Every month on the first Monday Every year on 7 December ' +
				'Every … days, weeks or months Done'
		);
		expect(body).toMatch(/aria-checked="true"[^>]*>.*Every month on the first Monday/s);
		expect(body.match(/aria-checked="true"/g)).toHaveLength(1);
	});

	it('AG: every N days, weeks or months, open, with − and +, the unit and the quick picks', async () => {
		const backend = new FakeTodos();
		backend.elsewhere({
			type: 'add_todo',
			todo_id: 't6',
			text: 'Reorder the prescription',
			due: '2026-12-07',
			repeat: 'FREQ=DAILY;INTERVAL=60'
		});
		const list = new TodoList(backend);
		await list.load();
		list.stop();
		const body = render(TodoSheet, { props: { list, todo: list.find('t6')!, picking: true, onclose: noop } }).body;

		expect(text(body)).toMatch(
			/Every year on 7 December Every 60 days − \+ days weeks months 28 days 30 days 56 days 60 days 90 days 3 months Done$/
		);
		expect(body).toMatch(/<input[^>]*type="number"[^>]*aria-label="How many"[^>]*value="60"/);
		expect(body).toMatch(/aria-checked="true"[^>]*>.*Every 60 days/s);
		expect(body.match(/aria-checked="true"/g)).toHaveLength(1);
		expect(body).toMatch(/aria-pressed="true"[^>]*>days</);
		expect(body).toMatch(/aria-pressed="true"[^>]*>60 days</);
	});

	it('D: swiping a repeating To-do asks Skip this one, with the next date, or Stop repeating', async () => {
		const body = render(Todos, { props: { list: await todos(), ...signedIn, choosing: 't3' } }).body;

		expect(body).toContain('aria-label="Put the bins out repeats"');
		expect(text(body)).toMatch(
			/Put the bins out Every week on Friday Skip this one Next: Fri 4 Dec Stop repeating Cancel$/
		);
	});

	it('Undo after removing a one-off', async () => {
		const list = await todos();
		list.remove('t4');
		const body = render(Todos, { props: { list, ...signedIn } }).body;
		list.undo();

		expect(text(body)).toContain('Fix the gate latch removed Undo');
	});

	it('the tabs, with the list showing marked', () => {
		const body = render(Tabs, { props: { tab: 'todos' } }).body;

		expect(text(body)).toBe('Shopping To-dos Photos Running');
		expect(body).toMatch(/aria-current="page"[^>]*>.*To-dos/s);
		expect(body.match(/aria-current/g)).toHaveLength(1);
	});
});

describe('Regulars (AB#111)', () => {
	/** A list with the regulars last fetched, as the phone's copy keeps them. */
	function withRegulars(...items: ServerItem[]) {
		const list = new ShoppingList(
			{ send: async () => {}, changes: async () => ({ items, seq: items.length }), regulars: async () => [] },
			{}
		);
		list.restore({
			seq: 0,
			known: {},
			queue: [],
			gone: [],
			regulars: ['Bread', 'Milk', 'Cheddar', 'Apples', 'Yoghurts', 'Butter', 'Orange juice', 'Kitchen roll']
		});
		list.stop();
		return list;
	}

	it('a Regulars button sits just above the add box', async () => {
		const body = render(Shopping, { props: { list: await shopping(item('1', 'Milk', 1)), ...signedIn } }).body;

		expect(text(body)).toMatch(/Milk Regulars Add$/);
		expect(body).toMatch(/<button class="regulars[^"]*">.*Regulars.*<\/button>.*<form class="add/s);
	});

	it('AH: the regulars, best first, nothing ticked, with Add at the bottom, disabled until one is ticked', () => {
		const body = render(Regulars, { props: { list: withRegulars(), open: true } }).body;

		expect(body).toContain('role="dialog" aria-label="Regulars"');
		expect(text(body)).toBe(
			'Regulars Long press to stop suggesting one ' +
				'Bread Milk Cheddar Apples Yoghurts Butter Orange juice Kitchen roll Add to Shopping'
		);
		expect(body).not.toContain('aria-checked="true"');
		expect(body).toMatch(/<button class="button primary[^"]*" disabled/);
	});

	it('AI: one stopped, with Undo, gone from the list', () => {
		const list = withRegulars();
		list.stopSuggesting('Kitchen roll');
		const body = render(Regulars, { props: { list, open: true } }).body;
		list.stop();

		expect(text(body)).toContain('Orange juice Stopped suggesting Kitchen roll Undo Add to Shopping');
	});

	it('nothing to suggest yet', () => {
		const list = new ShoppingList(
			{ send: async () => {}, changes: async () => ({ items: [], seq: 0 }), regulars: async () => [] },
			{}
		);
		const body = render(Regulars, { props: { list, open: true } }).body;

		expect(text(body)).toContain("Nothing to suggest Regulars come from what's been bought in the last 12 weeks.");
	});
});

describe('Running (AB#216, boards A to D)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 11, 29, 10, 0));
	});
	afterEach(() => vi.useRealTimers());

	const signedIn = { firstName: 'Ross', initial: 'R', onsignout: noop, onsignin: noop };

	/** Alex, with results at two events, and Sam, with none: made up. */
	async function running() {
		const backend = new FakeRunning();
		backend.addEvent({ id: '1500', name: '1500m', kind: 'time', spec: null, place: 'outdoor' });
		backend.addEvent({ id: '80h', name: '80m hurdles', kind: 'time', spec: '84cm', place: 'outdoor' });
		backend.elsewhere({ type: 'add_athlete', athlete_id: 'alex', name: 'Alex' });
		backend.elsewhere({ type: 'add_athlete', athlete_id: 'sam', name: 'Sam' });
		const result = (result_id: string, event_id: string, mark: number, date: string, meeting: string) =>
			backend.elsewhere({
				type: 'add_result',
				result_id,
				athlete_id: 'alex',
				event_id,
				mark,
				date,
				meeting,
				age_group: 'U16'
			});
		result('r1', '1500', 281.27, '2026-12-20', 'County Open');
		result('r2', '80h', 12.64, '2026-08-09', 'League match 4');
		const board = new RunningBoard(backend);
		board.restore(undefined);
		await board.refresh();
		board.stop();
		return board;
	}

	it('A: a card for each event, the PB as written on the results, a new one green, and the tabs below', async () => {
		const body = render(Running, { props: { board: await running(), ...signedIn } }).body;

		expect(text(body)).toBe(
			'PBs 2 events · last result 20 Dec Alex R 1500m Outdoor · U16 New PB 4:41.27 20 Dec 2026 · County Open ' +
				'80m hurdles 84cm · U16 12.64 9 Aug 2026 · League match 4 Add a result'
		);
		expect(body.match(/<li class="(?:[^"]* )?new[ "]/g)).toHaveLength(1);
	});

	it('B: the athletes under the pill, each with how many events, and Add an athlete', async () => {
		const body = render(Running, { props: { board: await running(), ...signedIn, switching: true } }).body;

		expect(text(body)).toContain('Alex R Alex 2 events Sam No results yet Add an athlete');
		expect(body).toMatch(/role="menuitemradio" aria-checked="true"[^>]*>s*Alex/);
	});

	it('C: an athlete with no results', async () => {
		const board = await running();
		board.select('sam');
		const body = render(Running, { props: { board, ...signedIn } }).body;

		expect(text(body)).toContain(
			"PBs No results yet Sam R No results yet Add Sam's first result after a race or a meet"
		);
	});

	it('D: the form, with the event, mark, date, meeting and age group, starting from the last age group', async () => {
		const body = render(Running, { props: { board: await running(), ...signedIn, adding: true } }).body;

		expect(body).toContain('role="dialog" aria-label="Add a result"');
		expect(text(body)).toContain('Add a result for Alex Cancel Event 1500m · Outdoor Mark Date Tue 29 Dec 2026');
		expect(text(body)).toContain('Meeting Age group Save');
		expect(body).toMatch(/aria-label="Age group"[^>]*value="U16"/);
	});

	it('with no athletes, the button adds one', () => {
		const board = new RunningBoard(new FakeRunning());
		const body = render(Running, { props: { board, ...signedIn } }).body;

		expect(text(body)).toContain('No athletes yet');
		expect(text(body)).toContain('Add the first one with the button below. Add an athlete');
	});
});
