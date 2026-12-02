import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timer } from '#lib/timers.ts';

// GET /api/screen tells the Pi's screen service whether to darken the screen. A timer that runs or rings keeps it lit
// (AB#152), since the sound stops when the screen is dark. Everything it reads is mocked: no real data is touched.

let at = new Date('2026-10-28T01:00:00Z'); // inside Lights out, 00:00 to 06:00
let timers: Timer[] = [];

vi.mock('#lib/server/now.ts', () => ({ now: () => at }));
vi.mock('#lib/server/screen.ts', () => ({ screenTouched: () => {}, screenTouches: () => 3 }));
vi.mock('#lib/server/settings.ts', () => ({
	readSleepHours: async () => ({
		sleep: { from: '22:00', until: '06:30' },
		lightsOut: { from: '00:00', until: '06:00' },
		lightsOutOn: true
	})
}));
vi.mock('#lib/server/timers/index.ts', () => ({ hubTimers: () => ({ list: () => timers }) }));

const { GET } = await import('./+server.ts');
const answer = async () => (await GET({} as Parameters<typeof GET>[0])).json();
const timer = (endsAt: string): Timer => ({ id: 1, minutes: 10, name: null, endsAt });

beforeEach(() => {
	at = new Date('2026-10-28T01:00:00Z');
	timers = [];
});

describe('GET /api/screen', () => {
	it('says lights out in Lights out hours with no timers', async () => {
		expect(await answer()).toMatchObject({ lightsOut: true, touches: 3 });
	});

	it('says not while a timer is running', async () => {
		timers = [timer('2026-10-28T01:10:00Z')];
		expect(await answer()).toMatchObject({ lightsOut: false });
	});

	it('says not while a timer rings, and lights out again once it has cleared', async () => {
		timers = [timer('2026-10-28T00:50:00Z')];
		expect(await answer()).toMatchObject({ lightsOut: false });
		at = new Date('2026-10-28T01:20:00Z');
		expect(await answer()).toMatchObject({ lightsOut: true });
	});

	it('says lights out again once the timer is stopped', async () => {
		timers = [timer('2026-10-28T01:10:00Z')];
		expect((await answer()).lightsOut).toBe(false);
		timers = [];
		expect((await answer()).lightsOut).toBe(true);
	});
});
