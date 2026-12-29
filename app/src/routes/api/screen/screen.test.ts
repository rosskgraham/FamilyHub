import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alarm } from '#lib/alarms.ts';
import type { Timer } from '#lib/timers.ts';

// GET /api/screen tells the Pi's screen service whether to darken the screen. A timer lights it from a minute before it
// finishes, and keeps it lit while it rings (AB#152, AB#211), since the sound stops when the screen is dark. Everything it reads is mocked: no real data is touched.

let at = new Date('2026-10-28T01:00:00Z'); // inside Lights out, 00:00 to 06:00
let timers: Timer[] = [];
let alarms: Alarm[] = [];

vi.mock('#lib/server/now.ts', () => ({ now: () => at }));
vi.mock('#lib/server/screen.ts', () => ({ screenTouched: () => {}, screenTouches: () => 3 }));
vi.mock('#lib/server/settings.ts', () => ({
	readSleepHours: async () => ({
		sleep: { from: '22:00', until: '06:30' },
		lightsOut: { from: '00:00', until: '06:00' },
		lightsOutOn: true
	})
}));
vi.mock('#lib/server/alarms/index.ts', () => ({ hubAlarms: () => ({ list: () => alarms }) }));
vi.mock('#lib/server/timers/index.ts', () => ({ hubTimers: () => ({ list: () => timers }) }));

const { announceAlexa } = await import('#lib/server/changes.ts');
const { GET } = await import('./+server.ts');
const answer = async () => (await GET({} as Parameters<typeof GET>[0])).json();
const alarm = (nextAt: string | null, enabled = true): Alarm => ({
	id: 1,
	time: '01:10',
	days: [],
	name: null,
	enabled,
	nextAt
});
const timer = (endsAt: string): Timer => ({ id: 1, minutes: 10, name: null, endsAt });

beforeEach(() => {
	at = new Date('2026-10-28T01:00:00Z');
	timers = [];
});

describe('GET /api/screen', () => {
	it('stays dark in Lights out while someone talks to Alexa (AB#164)', async () => {
		announceAlexa('started');
		expect(await answer()).toEqual({ lightsOut: true, touches: 3 });
		announceAlexa('ended');
		expect(await answer()).toEqual({ lightsOut: true, touches: 3 });
	});

	it('says lights out in Lights out hours with no timers', async () => {
		expect(await answer()).toMatchObject({ lightsOut: true, touches: 3 });
	});

	it('stays dark while a long timer runs, and lights a minute before it finishes (AB#211)', async () => {
		timers = [timer('2026-10-28T05:00:00Z')]; // a 5 h timer, finishing at 05:00
		expect(await answer()).toMatchObject({ lightsOut: true });
		at = new Date('2026-10-28T04:58:59Z');
		expect(await answer()).toMatchObject({ lightsOut: true });
		at = new Date('2026-10-28T04:59:00Z');
		expect(await answer()).toMatchObject({ lightsOut: false });
	});

	it('says not while a timer rings, and lights out again once it has cleared', async () => {
		timers = [timer('2026-10-28T00:50:00Z')];
		expect(await answer()).toMatchObject({ lightsOut: false });
		at = new Date('2026-10-28T01:20:00Z');
		expect(await answer()).toMatchObject({ lightsOut: true });
	});

	it('says lights out again once the timer is stopped', async () => {
		timers = [timer('2026-10-28T01:00:30Z')];
		expect((await answer()).lightsOut).toBe(false);
		timers = [];
		expect((await answer()).lightsOut).toBe(true);
	});

	describe('alarms (AB#153)', () => {
		it('says lights out until a minute before an alarm, then not', async () => {
			alarms = [alarm('2026-10-28T01:10:00Z')]; // rings at 01:10
			at = new Date('2026-10-28T01:08:59Z');
			expect((await answer()).lightsOut).toBe(true);
			at = new Date('2026-10-28T01:09:00Z');
			expect((await answer()).lightsOut).toBe(false);
		});

		it('stays lit while it rings, and goes dark again once it is stopped', async () => {
			alarms = [alarm('2026-10-28T01:10:00Z')];
			at = new Date('2026-10-28T01:12:00Z');
			expect((await answer()).lightsOut).toBe(false);
			alarms = [alarm('2026-10-29T01:10:00Z')]; // Stop moved it to tomorrow
			expect((await answer()).lightsOut).toBe(true);
		});

		it('ignores one that is switched off', async () => {
			alarms = [alarm(null, false)];
			expect((await answer()).lightsOut).toBe(true);
		});
	});
});
