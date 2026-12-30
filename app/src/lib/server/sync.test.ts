import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSync, forgetSyncs, RetryLater, sourceHealth, type Kept } from './sync.ts';
import { recentDrops } from './drops.ts';
import { TimedOut } from './timed-fetch.ts';

const MINUTE = 60_000;
/** Lets promises that are already settled run their callbacks. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A fetch that answers when told to, so a test can see what happens while it's waiting. */
function controlled<T>() {
	const calls: { resolve: (v: T) => void; reject: (e: unknown) => void }[] = [];
	const fetch = vi.fn(() => new Promise<T>((resolve, reject) => calls.push({ resolve, reject })));
	return { fetch, calls };
}

describe('createSync', () => {
	let now = Date.parse('2026-10-28T08:00:00Z');
	const clock = () => now;

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:00:00Z');
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('waits for the first answer when there’s nothing to show', async () => {
		const sync = createSync({ name: 'Test', fetch: async () => 'first', everyMs: 10 * MINUTE, clock });
		expect(await sync.read()).toEqual({ value: 'first', at: '2026-10-28T08:00:00.000Z', error: null, needsRoss: null });
	});

	it('answers at once after that, and fetches in the background when the answer is due', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		const first = sync.read();
		await settle();
		calls[0]!.resolve('first');
		await first;

		now += 5 * MINUTE;
		expect((await sync.read()).value).toBe('first');
		expect(fetch).toHaveBeenCalledTimes(1);

		now += 5 * MINUTE;
		expect((await sync.read()).value).toBe('first');
		expect(fetch).toHaveBeenCalledTimes(2);
		calls[1]!.resolve('second');
		await settle();
		expect((await sync.read()).value).toBe('second');
	});

	it('sends one request at a time, however many pages ask', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		const reads = [sync.read(), sync.read(), sync.refresh()];
		await settle();
		expect(fetch).toHaveBeenCalledTimes(1);
		calls[0]!.resolve('only');
		await Promise.all(reads);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('with nothing to show, waits for a fetch someone else started, and gets its answer (AB#178)', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		// Such as Needs attention, or another sync's first read, starting the first fetch.
		const first = sync.read();
		await settle();
		expect(fetch).toHaveBeenCalledTimes(1);

		let second: unknown = 'not yet';
		void sync.read().then((s) => (second = s));
		await settle();
		expect(second).toBe('not yet');

		calls[0]!.resolve('first');
		await first;
		await settle();
		expect(second).toEqual({ value: 'first', at: '2026-10-28T08:00:00.000Z', error: null, needsRoss: null });
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('with nothing to show, gets the error of a fetch someone else started, not just null (AB#178)', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		void sync.refresh().catch(() => {});
		await settle();
		const second = sync.read();
		calls[0]!.reject(new Error('offline'));
		const snapshot = await second;
		expect(snapshot.value).toBeNull();
		expect(snapshot.error).toEqual(new Error('offline'));
	});

	it('with something kept, answers at once while a fetch someone else started is under way', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		const first = sync.read();
		await settle();
		calls[0]!.resolve('first');
		await first;

		now += 10 * MINUTE;
		void sync.refresh();
		await settle();
		expect(fetch).toHaveBeenCalledTimes(2);
		expect((await sync.read()).value).toBe('first');
		calls[1]!.resolve('second');
	});

	it('with fresh, answers from a fetch started after the call, not one already under way', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		void sync.read();
		await settle();
		expect(fetch).toHaveBeenCalledTimes(1);

		// A change is made while that fetch is under way, so its answer may be from before the change.
		const fresh = [sync.refresh({ fresh: true }), sync.refresh({ fresh: true })];
		calls[0]!.resolve('before the change');
		await settle();
		expect(fetch).toHaveBeenCalledTimes(2);
		calls[1]!.resolve('after the change');
		await Promise.all(fresh);
		expect((await sync.read()).value).toBe('after the change');
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('with fresh and nothing under way, fetches once', async () => {
		const fetch = vi.fn(async () => 'now');
		const sync = createSync({ name: 'Test', fetch, everyMs: 10 * MINUTE, clock });
		await sync.refresh({ fresh: true });
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('keeps the last good answer when a fetch fails, and says why', async () => {
		let fail = false;
		const sync = createSync({
			name: 'Test',
			fetch: async () => {
				if (fail) throw new Error('offline');
				return 'good';
			},
			everyMs: 10 * MINUTE,
			clock
		});
		await sync.read();
		fail = true;
		now += 10 * MINUTE;
		await sync.refresh();
		const snapshot = await sync.read();
		expect(snapshot.value).toBe('good');
		expect(snapshot.at).toBe('2026-10-28T08:00:00.000Z');
		expect(snapshot.error).toEqual(new Error('offline'));
	});

	it('tries again sooner after a failure, then less often, up to its own interval', async () => {
		const fetch = vi.fn(async () => {
			throw new Error('offline');
		});
		const sync = createSync({ name: 'Test', fetch, everyMs: 2 * MINUTE, clock });
		await sync.read();
		const triesAfter = async (ms: number) => {
			now += ms;
			await sync.read();
			await settle();
			return fetch.mock.calls.length;
		};
		expect(await triesAfter(14_000)).toBe(1);
		expect(await triesAfter(1_000)).toBe(2); // 15 s
		expect(await triesAfter(29_000)).toBe(2);
		expect(await triesAfter(1_000)).toBe(3); // 30 s
		expect(await triesAfter(60_000)).toBe(4); // 1 min
		expect(await triesAfter(119_000)).toBe(4);
		expect(await triesAfter(1_000)).toBe(5); // 2 min, its own interval, not 4
	});

	it('needs Ross once failures have run for an hour, and logs it once', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		let fail = true;
		const sync = createSync({
			name: 'Octopus',
			fetch: async () => {
				if (fail) throw new Error('offline');
				return 'good';
			},
			everyMs: 10 * MINUTE,
			clock
		});
		await sync.read();
		for (let i = 0; i < 7; i++) {
			now += 10 * MINUTE;
			await sync.refresh();
		}
		expect((await sync.read()).needsRoss).toBe('2026-10-28T08:00:00.000Z');
		const hourLines = error.mock.calls.filter(([line]) => String(line).includes('over an hour'));
		expect(hourLines).toEqual([['Octopus sync failing for over an hour, since 2026-10-28T08:00:00.000Z']]);

		fail = false;
		await sync.refresh();
		expect((await sync.read()).needsRoss).toBeNull();
	});

	it('shows what was kept on disk straight away after a restart, and checks for something newer', async () => {
		const { fetch, calls } = controlled<string>();
		const sync = createSync({
			name: 'Test',
			fetch,
			everyMs: 10 * MINUTE,
			load: async () => ({ value: 'from disk', at: '2026-10-28T07:00:00.000Z' }),
			clock
		});
		expect(await sync.read()).toMatchObject({ value: 'from disk', at: '2026-10-28T07:00:00.000Z' });
		await settle();
		expect(fetch).toHaveBeenCalledTimes(1);
		calls[0]!.resolve('fresh');
	});

	it('keeps an answer on disk when it changes, and otherwise hourly', async () => {
		const saved: Kept<string>[] = [];
		let answer = 'a';
		const sync = createSync({
			name: 'Test',
			fetch: async () => answer,
			everyMs: 10 * MINUTE,
			save: async (k) => {
				saved.push(k);
			},
			clock
		});
		await sync.refresh();
		now += 10 * MINUTE;
		await sync.refresh();
		answer = 'b';
		now += 10 * MINUTE;
		await sync.refresh();
		now += 60 * MINUTE;
		await sync.refresh();
		expect(saved.map((k) => [k.value, k.at.slice(11, 16)])).toEqual([
			['a', '08:00'],
			['b', '08:20'],
			['b', '09:20']
		]);
	});

	it('carries on when the copy on disk can’t be read or written', async () => {
		const sync = createSync({
			name: 'Test',
			fetch: async () => 'fresh',
			everyMs: 10 * MINUTE,
			load: async () => {
				throw new SyntaxError('Unexpected end of JSON input');
			},
			save: async () => {
				throw new Error('disk full');
			},
			clock
		});
		expect((await sync.read()).value).toBe('fresh');
	});

	it('asks again as often as a changing interval says', async () => {
		let plugged = true;
		const fetch = vi.fn(async () => 'slots');
		const sync = createSync({ name: 'Slots', fetch, everyMs: () => (plugged ? 10 * MINUTE : 60 * MINUTE), clock });
		await sync.read();
		plugged = false;
		now += 10 * MINUTE;
		await sync.read();
		expect(fetch).toHaveBeenCalledTimes(1);
		plugged = true;
		await sync.read();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	describe('the logs', () => {
		const offline = () =>
			new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });

		it('logs every failure with the cause underneath, for a source that logs each', async () => {
			const error = vi.spyOn(console, 'error').mockImplementation(() => {});
			const sync = createSync({
				name: 'Weather',
				fetch: async () => {
					throw offline();
				},
				everyMs: 10 * MINUTE,
				clock
			});
			await sync.refresh();
			now += 10 * MINUTE;
			await sync.refresh();
			expect(error.mock.calls).toEqual([
				['Weather sync failed:', 'fetch failed (cause: ECONNRESET read ECONNRESET)'],
				['Weather sync failed:', 'fetch failed (cause: ECONNRESET read ECONNRESET)']
			]);
		});

		it('logs a run of failures once when it starts, with the cause, and once when it ends, for how long and how many', async () => {
			const error = vi.spyOn(console, 'error').mockImplementation(() => {});
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			let fail = true;
			const sync = createSync({
				name: 'Heating',
				fetch: async () => {
					if (fail) throw offline();
					return 'warm';
				},
				everyMs: 2 * MINUTE,
				clock,
				logOnce: true
			});
			now = Date.parse('2026-11-24T18:41:18Z');
			await sync.refresh();
			for (let i = 0; i < 10; i++) {
				now += 2 * MINUTE;
				await sync.refresh();
			}
			fail = false;
			now += MINUTE;
			await sync.refresh();
			now += 2 * MINUTE;
			await sync.refresh();

			expect(error.mock.calls).toEqual([
				['Heating sync failing, since 2026-11-24T18:41:18.000Z:', 'fetch failed (cause: ECONNRESET read ECONNRESET)']
			]);
			expect(info.mock.calls).toEqual([['Heating sync working again after 21 min, 11 failures']]);
		});

		it('waits as long as the source asked before trying again (AB#221)', async () => {
			vi.spyOn(console, 'error').mockImplementation(() => {});
			let asked = 0;
			const sync = createSync({
				name: 'Škoda',
				fetch: async () => {
					asked++;
					throw new RetryLater('answered 429', 40 * MINUTE);
				},
				everyMs: 15 * MINUTE,
				clock
			});
			await sync.read();
			now += 40 * MINUTE - 1;
			await sync.read();
			expect(asked).toBe(1);
			now += 1;
			await sync.read();
			expect(asked).toBe(2);
		});

		it('says one failure, not failures, after a run of one', async () => {
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			let fail = true;
			const sync = createSync({
				name: 'Heating',
				fetch: async () => {
					if (fail) throw new Error('offline');
					return 'warm';
				},
				everyMs: 2 * MINUTE,
				clock,
				logOnce: true
			});
			await sync.refresh();
			fail = false;
			now += 40_000;
			await sync.refresh();
			expect(info.mock.calls).toEqual([['Heating sync working again after 40 s, 1 failure']]);
		});

		it('logs nothing when it works, and no recovery line for a source that logs each failure', async () => {
			const info = vi.spyOn(console, 'info').mockImplementation(() => {});
			const error = vi.spyOn(console, 'error').mockImplementation(() => {});
			let fail = false;
			const sync = createSync({
				name: 'Weather',
				fetch: async () => {
					if (fail) throw new Error('offline');
					return 'sunny';
				},
				everyMs: 10 * MINUTE,
				clock
			});
			await sync.refresh();
			now += 10 * MINUTE;
			await sync.refresh();
			expect(error).not.toHaveBeenCalled();
			fail = true;
			now += 10 * MINUTE;
			await sync.refresh();
			fail = false;
			now += 10 * MINUTE;
			await sync.refresh();
			expect(info).not.toHaveBeenCalled();
		});
	});
});

describe('sourceHealth', () => {
	let now = Date.parse('2026-10-28T08:00:00Z');
	const clock = () => now;
	const failing = (name: string, source?: string) =>
		createSync({
			name,
			source,
			fetch: async (): Promise<string> => {
				throw new Error('offline');
			},
			everyMs: 10 * MINUTE,
			clock
		});

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:00:00Z');
		forgetSyncs();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** Fails every ten minutes for an hour, so each sync's needsRoss is set from `now` at the start. */
	async function anHourOf(...syncs: ReturnType<typeof failing>[]) {
		await Promise.all(syncs.map((s) => s.read()));
		for (let i = 0; i < 6; i++) {
			now += 10 * MINUTE;
			await Promise.all(syncs.map((s) => s.refresh()));
		}
	}

	it('lists every source, with needsRoss once it has failed for an hour', async () => {
		const ok = createSync({ name: 'Weather', fetch: async () => 'sunny', everyMs: 10 * MINUTE, clock });
		await ok.read();
		await anHourOf(failing('Calendar'));
		expect(sourceHealth()).toEqual([
			{ source: 'Weather', needsRoss: null, error: null },
			{ source: 'Calendar', needsRoss: '2026-10-28T08:00:00.000Z', error: expect.any(Error) }
		]);
	});

	it('makes one source of syncs that share it, from the earliest needsRoss', async () => {
		const tariff = failing('Octopus tariff', 'Octopus');
		await tariff.read();
		now += 5 * MINUTE;
		const slots = failing('Octopus slots', 'Octopus');
		await anHourOf(tariff, slots);
		expect(sourceHealth()).toEqual([
			{ source: 'Octopus', needsRoss: '2026-10-28T08:00:00.000Z', error: expect.any(Error) }
		]);
	});

	it('forgets a sync once another with the same name replaces it, such as for a new week', async () => {
		await anHourOf(failing('Calendar'));
		createSync({ name: 'Calendar', fetch: async () => [], everyMs: 10 * MINUTE, clock });
		expect(sourceHealth()).toEqual([{ source: 'Calendar', needsRoss: null, error: null }]);
	});

	it('asks again in the background when an answer is due, so a page nobody opens still clears', async () => {
		let fail = true;
		const sync = createSync({
			name: 'Zappi status',
			fetch: async () => {
				if (fail) throw new Error('offline');
				return 'charging';
			},
			everyMs: 10 * MINUTE,
			clock
		});
		await anHourOf(sync);
		fail = false;
		now += 10 * MINUTE;
		expect(sourceHealth()[0]!.needsRoss).not.toBeNull();
		await settle();
		await settle();
		expect(sourceHealth()[0]!.needsRoss).toBeNull();
	});
});

describe('internet drops (AB#72)', () => {
	let now = Date.parse('2026-10-28T08:00:00Z');
	const clock = () => now;
	const timingOut = (name: string, source?: string) =>
		createSync({
			name,
			source,
			fetch: async (): Promise<string> => {
				throw new TimedOut(false, 10_000, null);
			},
			everyMs: 10 * MINUTE,
			clock
		});

	beforeEach(() => {
		now = Date.parse('2026-10-28T08:00:00Z');
		forgetSyncs();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('notes each source’s network failures, so 3 failing together is a drop', async () => {
		await timingOut('Calendar').read();
		now += 2000;
		await timingOut('Weather').read();
		expect(recentDrops(now)).toBeNull();
		now += 2000;
		await timingOut('Nest').read();
		expect(recentDrops(now)).toEqual({ count: 1, since: '2026-10-28T08:00:00.000Z' });
	});

	it('counts the syncs of one source as one source', async () => {
		await timingOut('Octopus tariff', 'Octopus').read();
		await timingOut('Octopus slots', 'Octopus').read();
		await timingOut('Weather').read();
		expect(recentDrops(now)).toBeNull();
	});

	it('forgets the drops with the syncs, for tests', async () => {
		await Promise.all(['Calendar', 'Weather', 'Nest'].map((name) => timingOut(name).read()));
		expect(recentDrops(now)).not.toBeNull();
		forgetSyncs();
		expect(recentDrops(now)).toBeNull();
	});
});
