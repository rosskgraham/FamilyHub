import { beforeEach, describe, expect, it, vi } from 'vitest';

const addAll = vi.fn(async (_names: string[]) => 200);
vi.mock('#lib/server/shopping/index.ts', () => ({ shopping: { addAll } }));

const { POST } = await import('./+server.ts');

const post = (body: unknown) =>
	POST({
		request: new Request('http://hub/api/shopping/add', { method: 'POST', body: JSON.stringify(body) })
	} as Parameters<typeof POST>[0]);

const status = async (body: unknown) => {
	try {
		return ((await post(body)) as Response).status;
	} catch (e) {
		return (e as { status: number }).status;
	}
};

beforeEach(() => addAll.mockClear());

describe('POST /api/shopping/add (AB#100)', () => {
	it('adds each name as its own Shopping item, trimmed, in one go', async () => {
		expect(await status({ names: [' beef mince ', 'spaghetti'] })).toBe(200);
		expect(addAll).toHaveBeenCalledWith(['beef mince', 'spaghetti']);
	});

	it('takes a meal’s 50 ingredients at once, and no more', async () => {
		const names = (n: number) => Array.from({ length: n }, (_, i) => `Ingredient ${i + 1}`);
		expect(await status({ names: names(50) })).toBe(200);
		expect(addAll).toHaveBeenCalledWith(names(50));
		expect(await status({ names: names(51) })).toBe(400);
		expect(addAll).toHaveBeenCalledTimes(1);
	});

	it('turns down nothing to add, an empty name, or not a list', async () => {
		for (const body of [{ names: [] }, { names: ['milk', '  '] }, { names: 'milk' }, null])
			expect(await status(body)).toBe(400);
		expect(addAll).not.toHaveBeenCalled();
	});
});
