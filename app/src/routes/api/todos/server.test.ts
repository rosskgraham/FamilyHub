import { describe, expect, it, vi } from 'vitest';

// The feed is a stand-in, so no test reaches the Household's To-dos (in the backend or the Hub's data folder).
const apply = vi.fn(async () => 202 as const);
vi.mock('#lib/server/todos/index.ts', () => ({ todos: { apply } }));

const { POST } = await import('./+server.ts');

async function post(body: unknown): Promise<number> {
	const request = new Request('http://hub/api/todos', { method: 'POST', body: JSON.stringify(body) });
	try {
		return ((await POST({ request } as Parameters<typeof POST>[0])) as Response).status;
	} catch (e) {
		// SvelteKit's error() throws its answer.
		return (e as { status: number }).status;
	}
}

describe('POST /api/todos (AB#122)', () => {
	it.each([
		['empty text', { action: 'add', text: ' ', due: null }],
		['a bad date', { action: 'edit', id: 't1', due: '2026-13' }],
		['a repeat that isn’t a preset', { action: 'add', text: 'Oven', due: '2026-12-07', repeat: 'FREQ=HOURLY' }],
		['a repeat with no date', { action: 'add', text: 'Oven', due: null, repeat: 'FREQ=DAILY' }],
		['an edit leaving a repeat with no date', { action: 'edit', id: 't1', due: null, repeat: 'FREQ=DAILY' }]
	])('refuses %s with 400, and queues nothing', async (_, body) => {
		apply.mockClear();
		expect(await post(body)).toBe(400);
		expect(apply).not.toHaveBeenCalled();
	});

	it('passes an add with a repeat, and an edit, to the To-dos, which queue them while the backend is away', async () => {
		apply.mockClear();
		const add = { action: 'add', text: 'Descale the kettle', due: '2026-12-07', repeat: 'FREQ=MONTHLY;BYDAY=1MO' };
		expect(await post(add)).toBe(202);
		expect(await post({ action: 'edit', id: 't1', text: 'Change the water filter' })).toBe(202);
		expect(apply.mock.calls).toEqual([[add], [{ action: 'edit', id: 't1', text: 'Change the water filter' }]]);
	});
});
