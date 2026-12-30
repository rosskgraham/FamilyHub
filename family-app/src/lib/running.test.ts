import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRunning, ids } from './fakes.ts';
import { Live, type LiveSocket } from './live.ts';
import { RunningBoard } from './running.svelte.ts';
import { SignedOut } from './synced.svelte.ts';

// Tuesday 29 December 2026, mid-morning, on the phone's own clock. Alex and Sam are made up.
const NOW = new Date(2026, 11, 29, 10, 0);

async function setUp(memberId: string | null = null) {
	const backend = new FakeRunning();
	backend.memberId = memberId;
	backend.addEvent({ id: '1500', name: '1500m', kind: 'time', spec: null, place: 'outdoor' });
	backend.addEvent({ id: 'hj', name: 'High jump', kind: 'distance', spec: null, place: 'outdoor' });
	backend.elsewhere({ type: 'add_athlete', athlete_id: 'alex', name: 'Alex', member_id: 'member-alex' });
	backend.elsewhere({ type: 'add_athlete', athlete_id: 'sam', name: 'Sam' });
	backend.elsewhere({
		type: 'add_result',
		result_id: 'a1',
		athlete_id: 'alex',
		event_id: '1500',
		mark: 285.1,
		date: '2026-06-01'
	});
	backend.elsewhere({
		type: 'add_result',
		result_id: 'a2',
		athlete_id: 'alex',
		event_id: '1500',
		mark: 281.27,
		date: '2026-09-14',
		meeting: 'County Open',
		age_group: 'U16'
	});
	backend.elsewhere({
		type: 'add_result',
		result_id: 'a3',
		athlete_id: 'alex',
		event_id: 'hj',
		mark: 1.58,
		date: '2026-12-20'
	});
	const onchange = vi.fn();
	const board = new RunningBoard(backend, { onchange, newId: ids() });
	board.restore(undefined);
	await board.refresh();
	return { backend, board, onchange };
}

/** Lets the background sends and catch-ups finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

const cards = (board: RunningBoard) =>
	board.cards.map((card) => `${card.event.name} ${card.mark} ${card.newPb ? 'new' : ''}`.trim());

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('which athlete the board opens on', () => {
	it('is the signed-in Member, if they are an athlete', async () => {
		const { board } = await setUp('member-alex');

		expect(board.current?.name).toBe('Alex');
	});

	it('is the last one picked on this phone, if the Member is no athlete', async () => {
		const { board } = await setUp('someone-else');
		board.select('sam');

		const saved = board.snapshot();
		const next = new RunningBoard(new FakeRunning());
		next.restore(saved);

		expect(next.current?.name).toBe('Sam');
	});

	it('is the first by name if nobody has been picked', async () => {
		const { board } = await setUp();

		expect(board.current?.name).toBe('Alex');
	});

	it('lets the Member switch to another athlete for now', async () => {
		const { board } = await setUp('member-alex');
		board.select('sam');

		expect(board.current?.name).toBe('Sam');
		expect(board.cards).toEqual([]);
	});
});

describe('the board (screen A) and an athlete with no results (screen C)', () => {
	it('shows a card per event, the newest result first, a PB from the last 14 days as new', async () => {
		const { board } = await setUp('member-alex');

		expect(cards(board)).toEqual(['High jump 1.58 new', '1500m 281.27']);
		expect(board.subtitle).toBe('2 events · last result 20 Dec');
	});

	it('says No results yet for an athlete with none', async () => {
		const { board } = await setUp('member-alex');
		board.select('sam');

		expect(board.subtitle).toBe('No results yet');
	});

	it('lists the athletes with how many events each has', async () => {
		const { board } = await setUp('member-alex');

		expect(board.athletes.map((athlete) => [athlete.name, athlete.events])).toEqual([
			['Alex', 2],
			['Sam', 0]
		]);
	});
});

describe('adding an athlete (screen B)', () => {
	it('shows them at once, switches to them, and sends add_athlete', async () => {
		const { board, backend } = await setUp('member-alex');

		expect(board.addAthlete('  Jo ')).toBe(true);

		expect(board.current?.name).toBe('Jo');
		await settle();
		expect(backend.sent.at(-1)).toEqual([{ id: 'id-2', type: 'add_athlete', athlete_id: 'id-1', name: 'Jo' }]);
		expect([...backend.athletes.values()].map((athlete) => athlete.name)).toContain('Jo');
	});

	it('refuses an empty name, and switches to an athlete already there rather than adding a twin', async () => {
		const { board, backend } = await setUp('member-alex');

		expect(board.addAthlete('   ')).toBe(false);
		expect(board.addAthlete('sam')).toBe(true);

		expect(board.current?.name).toBe('Sam');
		await settle();
		expect(backend.sent).toEqual([]);
	});
});

describe('adding a result (screen D)', () => {
	const fields = { eventId: '1500', mark: 279.8, date: '2026-12-29', meeting: 'Winter Open', ageGroup: 'U16' };

	it('shows it on the board at once, as a new PB, and sends one add_result', async () => {
		const { board, backend } = await setUp('member-alex');
		backend.failing = new Error('No signal');

		expect(board.addResult(fields)).toBe(true);

		expect(cards(board)).toContain('1500m 279.8 new');
		expect(board.waiting).toBe(1);
		await settle();
		backend.failing = null;
		await board.refresh();
		expect(backend.sent.at(-1)).toEqual([
			{
				id: 'id-1',
				type: 'add_result',
				result_id: 'id-2',
				athlete_id: 'alex',
				event_id: '1500',
				mark: 279.8,
				date: '2026-12-29',
				meeting: 'Winter Open',
				age_group: 'U16'
			}
		]);
		expect(board.waiting).toBe(0);
		expect(cards(board)).toContain('1500m 279.8 new');
	});

	it('leaves out a meeting and age group that are empty', async () => {
		const { board, backend } = await setUp('member-alex');

		board.addResult({ ...fields, meeting: ' ', ageGroup: '' });
		await settle();

		expect(backend.sent.at(-1)![0]).not.toHaveProperty('meeting');
		expect(backend.sent.at(-1)![0]).not.toHaveProperty('age_group');
	});

	it('refuses a mark of nothing, a bad date or an unknown event', async () => {
		const { board, backend } = await setUp('member-alex');

		expect(board.addResult({ ...fields, mark: 0 })).toBe(false);
		expect(board.addResult({ ...fields, date: '29/12/2026' })).toBe(false);
		expect(board.addResult({ ...fields, eventId: 'nope' })).toBe(false);
		await settle();
		expect(backend.sent).toEqual([]);
	});

	it('says whether the typed mark is a PB, by how much, from this athlete only', async () => {
		const { board } = await setUp('member-alex');

		expect(board.pbWords('1500', 279.8)).toBe('A PB, by 1.47s');
		expect(board.pbWords('1500', 290)).toBeNull();
		expect(board.pbWords('hj', 1.61)).toBe('A PB, by 0.03m');
		board.select('sam');
		expect(board.pbWords('1500', 290)).toBe('A PB');
	});

	it('starts the age group from the last one the athlete used, and the events from theirs', async () => {
		const { board } = await setUp('member-alex');

		expect(board.lastAgeGroup).toBe('U16');
		expect(board.eventsToPick.map((event) => event.name)).toEqual(['High jump', '1500m']);
		board.select('sam');
		expect(board.lastAgeGroup).toBeNull();
		expect(board.eventsToPick.map((event) => event.name)).toEqual(['1500m', 'High jump']);
	});
});

describe("another phone's changes and the phone's copy", () => {
	it('shows a result added elsewhere after a catch-up, and drops one removed', async () => {
		const { board, backend } = await setUp('member-alex');
		backend.elsewhere({
			type: 'add_result',
			result_id: 'a4',
			athlete_id: 'alex',
			event_id: '1500',
			mark: 270,
			date: '2026-12-28'
		});
		await board.catchUp();
		expect(cards(board)).toContain('1500m 270 new');

		backend.removeResult('a4');
		await board.catchUp();
		expect(cards(board)).toContain('1500m 281.27');
	});

	it('keeps a change made with no signal, and sends it when the signal is back', async () => {
		const { board, backend } = await setUp('member-alex');
		backend.failing = new Error('No signal');
		board.addResult({ eventId: 'hj', mark: 1.6, date: '2026-12-29', meeting: '', ageGroup: '' });
		await settle();
		expect(board.reach).toBe('offline');

		const phone = new RunningBoard(backend, { newId: ids() });
		phone.restore(structuredClone(board.snapshot()));
		expect(cards(phone)).toContain('High jump 1.6 new');

		backend.failing = null;
		await phone.refresh();
		expect([...backend.results.values()].some((result) => result.mark === 1.6)).toBe(true);
		expect(phone.waiting).toBe(0);
		phone.stop();
	});

	it('needs signing in again when the backend says so, keeping the result', async () => {
		const { board, backend } = await setUp('member-alex');
		backend.failing = new SignedOut();

		board.addResult({ eventId: 'hj', mark: 1.6, date: '2026-12-29', meeting: '', ageGroup: '' });
		await settle();

		expect(board.reach).toBe('signed-out');
		expect(board.waiting).toBe(1);
	});

	it('catches up when a live update says Running changed', async () => {
		const { board, backend } = await setUp('member-alex');
		const sockets: { onmessage: ((event: { data: unknown }) => void) | null }[] = [];
		const live = new Live({
			liveUrl: async () => 'wss://live.example/client',
			onchanged: (list, seq) => {
				if (list === 'running') void board.heard(seq);
			},
			onconnected: () => {},
			onsignedout: () => {},
			open: () => {
				const socket = { onopen: null, onmessage: null, onclose: null, close() {} } as LiveSocket;
				sockets.push(socket);
				return socket;
			}
		});
		live.start();
		await settle();
		backend.elsewhere({
			type: 'add_result',
			result_id: 'a5',
			athlete_id: 'alex',
			event_id: '1500',
			mark: 270,
			date: '2026-12-28'
		});

		sockets[0]!.onmessage!({ data: JSON.stringify({ list: 'running', seq: backend.seq }) });
		await settle();

		expect(cards(board)).toContain('1500m 270 new');
		live.stop();
	});
});
