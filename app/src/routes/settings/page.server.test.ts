import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInNeeded } from '#lib/server/google/errors.ts';

// The Settings load, with everything it reads stubbed, so nothing touches the Hub's own data or reaches Google.

const google = vi.hoisted(() => ({
	configured: true,
	signedIn: true,
	listCalendars: vi.fn(),
	listTaskLists: vi.fn()
}));

vi.mock('#lib/server/google/auth.ts', async () => ({
	...(await vi.importActual<object>('#lib/server/google/errors.ts')),
	isConfigured: () => google.configured,
	isSignedIn: async () => google.signedIn,
	signOut: async () => {}
}));
vi.mock('#lib/server/calendar/google.ts', () => ({ listCalendars: () => google.listCalendars() }));
vi.mock('#lib/server/tasks/google.ts', () => ({ listTaskLists: () => google.listTaskLists() }));
vi.mock('#lib/server/backup/index.ts', () => ({ readBackupStatus: async () => null }));
vi.mock('#lib/server/household.ts', () => ({ householdConfig: () => ({ members: [], everyone: 'slate' }) }));
vi.mock('#lib/server/nest/index.ts', () => ({ nestConfigured: () => false }));
vi.mock('#lib/server/network.ts', () => ({ hubNetwork: async () => null }));
vi.mock('#lib/server/pi-temperature.ts', () => ({ piTemperature: () => null }));
vi.mock('#lib/server/settings.ts', () => ({ readSettings: async () => ({ calendars: {} }) }));
vi.mock('#lib/server/started.ts', () => ({ serverStartedAt: () => new Date('2026-11-29T08:00:00Z') }));
vi.mock('#lib/server/update.ts', () => ({ canCheckForUpdates: () => false, readUpdateStatus: async () => null }));

const { load } = await import('./+page.server.ts');

type Data = Exclude<Awaited<ReturnType<typeof load>>, void>;
const run = () =>
	load({ url: new URL('http://localhost/settings') } as unknown as Parameters<typeof load>[0]) as Promise<Data>;

const never = () => new Promise<never>(() => {});
const PENDING = Symbol('pending');
/** What a promise has settled to by the next turn, or PENDING. */
const settledSoon = <T>(p: Promise<T>) =>
	Promise.race([p, new Promise<typeof PENDING>((resolve) => setTimeout(() => resolve(PENDING), 20))]);

beforeEach(() => {
	google.configured = true;
	google.signedIn = true;
	google.listCalendars.mockReset();
	google.listTaskLists.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('the Settings load', () => {
	it('returns without waiting for Google, with its lists still on their way', async () => {
		google.listCalendars.mockImplementation(never);
		google.listTaskLists.mockImplementation(never);

		const data = await settledSoon(run());
		expect(data).not.toBe(PENDING);
		const { google: g, googleLists } = data as Data;
		expect(g).toEqual({ step: 'signed-in' });
		expect(await settledSoon(googleLists!)).toBe(PENDING);
	});

	it('gives the Calendars and task lists once Google answers', async () => {
		google.listCalendars.mockResolvedValue([{ id: 'family@group', summary: 'Family', primary: false }]);
		google.listTaskLists.mockResolvedValue([{ id: 'list-1', title: 'To-dos' }]);

		const { googleLists } = await run();
		expect(await googleLists).toEqual({
			step: 'ready',
			calendars: [{ id: 'family@group', summary: 'Family', primary: false }],
			taskLists: [{ id: 'list-1', title: 'To-dos' }]
		});
	});

	it('says Google can’t be reached when it doesn’t answer', async () => {
		google.listCalendars.mockRejectedValue(new Error('Timed out after 10 s: never connected'));
		google.listTaskLists.mockImplementation(never);

		const { googleLists } = await run();
		expect(await googleLists).toEqual({ step: 'unreachable' });
	});

	it('says the sign-in has ended when Google has ended it', async () => {
		google.listCalendars.mockRejectedValue(new SignInNeeded());
		google.listTaskLists.mockImplementation(never);

		const { googleLists } = await run();
		expect(await googleLists).toEqual({ step: 'ended' });
	});

	it('asks nothing of Google before it’s set up or signed in', async () => {
		google.signedIn = false;
		expect(await run()).toMatchObject({ google: { step: 'sign-in' }, googleLists: null });
		google.configured = false;
		expect(await run()).toMatchObject({ google: { step: 'credentials' }, googleLists: null });
		expect(google.listCalendars).not.toHaveBeenCalled();
	});
});
