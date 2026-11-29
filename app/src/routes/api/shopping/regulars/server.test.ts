import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({}));
const addAll = vi.fn(async (_names: string[]) => 200);
vi.mock('#lib/server/shopping/index.ts', () => ({ shopping: { addAll } }));
vi.mock('#lib/server/meals/index.ts', () => ({ meals: {} }));

const { POST } = await import('./+server.ts');

const status = async (body: unknown) => {
	try {
		const request = new Request('http://hub/api/shopping/regulars', { method: 'POST', body: JSON.stringify(body) });
		return ((await POST({ request } as Parameters<typeof POST>[0])) as Response).status;
	} catch (e) {
		return (e as { status: number }).status;
	}
};

beforeEach(() => addAll.mockClear());

describe('POST /api/shopping/regulars, add (AB#107)', () => {
	it('takes every planned meal’s ingredients and the 24 regulars at once, and no more', async () => {
		// 7 days of meals with 50 ingredients each, and 24 regulars.
		const names = (n: number) => Array.from({ length: n }, (_, i) => `Item ${i + 1}`);
		expect(await status({ action: 'add', names: names(7 * 50 + 24) })).toBe(200);
		expect(addAll).toHaveBeenCalledWith(names(374));
		expect(await status({ action: 'add', names: names(375) })).toBe(400);
		expect(addAll).toHaveBeenCalledTimes(1);
	});
});
