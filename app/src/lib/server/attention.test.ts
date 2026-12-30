import { describe, expect, it } from 'vitest';
import { attentionItems, type Signals } from './attention.ts';
import { createDropLog } from './drops.ts';
import { SignInNeeded } from './google/errors.ts';
import { TimedOut } from './timed-fetch.ts';
import type { SourceHealth } from './sync.ts';

const NOW = new Date('2026-10-28T08:15:00Z');
const HOUR = 3600_000;
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();

const fine = (source: string): SourceHealth => ({ source, needsRoss: null, error: null });
const failing = (source: string, since: string, error: unknown = new Error('offline')): SourceHealth => ({
	source,
	needsRoss: since,
	error
});

const signals = (more: Partial<Signals>): Signals => ({
	now: NOW,
	sources: [],
	backup: null,
	googleSignInEnded: null,
	temperature: null,
	backupAge: true,
	drops: null,
	...more
});

describe('attentionItems', () => {
	it('has nothing with nothing to flag', () => {
		const items = attentionItems(
			signals({
				sources: [fine('Calendar'), fine('Weather')],
				backup: { lastAt: ago(10), failingSince: null, needsSignIn: false },
				temperature: { highest: 55, warmSince: null, hotSince: null }
			})
		);
		expect(items).toEqual([]);
	});

	it('gives every item a kind, a level, what’s wrong, what it means, what to do, and since when', () => {
		const [item] = attentionItems(signals({ sources: [failing('Calendar', ago(2)), fine('Weather')] }));
		expect(item).toEqual({
			kind: 'source:Calendar',
			level: 'red',
			what: expect.stringContaining('Calendar'),
			means: expect.any(String),
			todo: expect.any(String),
			since: ago(2)
		});
		expect(item!.means).not.toBe('');
		expect(item!.todo).not.toBe('');
	});

	it('names a source whose needsRoss is set, from that time', () => {
		const items = attentionItems(signals({ sources: [fine('Calendar'), failing('Octopus', ago(1.5))] }));
		expect(items.map((i) => [i.kind, i.level, i.since])).toEqual([['source:Octopus', 'red', ago(1.5)]]);
		expect(items[0]!.what).toContain('Octopus');
	});

	it('makes every source failing together one “Can’t reach the internet” item, from the earliest', () => {
		const items = attentionItems(
			signals({
				sources: [failing('Calendar', ago(1.2)), failing('Weather', ago(1.5)), failing('Nest', ago(1.1))]
			})
		);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			kind: 'internet',
			level: 'red',
			what: 'Can’t reach the internet',
			since: ago(1.5)
		});
	});

	it('names the one source when it’s the only one the Hub fetches', () => {
		const items = attentionItems(signals({ sources: [failing('Weather', ago(1))] }));
		expect(items.map((i) => i.kind)).toEqual(['source:Weather']);
	});

	it('flags the backup when it needs signing in again', () => {
		const items = attentionItems(signals({ backup: { lastAt: ago(20), failingSince: ago(6), needsSignIn: true } }));
		expect(items.map((i) => [i.kind, i.level, i.since])).toEqual([['backup-sign-in', 'red', ago(6)]]);
	});

	it('flags the backup when there’s been none for 2 days, from the last one', () => {
		const items = attentionItems(signals({ backup: { lastAt: ago(49), failingSince: ago(25), needsSignIn: false } }));
		expect(items.map((i) => [i.kind, i.level, i.since])).toEqual([['backup-overdue', 'red', ago(49)]]);
	});

	it('flags a backup that has never worked once it has failed for 2 days', () => {
		const items = attentionItems(signals({ backup: { lastAt: null, failingSince: ago(48), needsSignIn: false } }));
		expect(items.map((i) => i.kind)).toEqual(['backup-overdue']);
	});

	it('leaves a backup under 2 days old alone', () => {
		const items = attentionItems(signals({ backup: { lastAt: ago(47), failingSince: ago(23), needsSignIn: false } }));
		expect(items).toEqual([]);
	});

	it('leaves the backup’s age alone where backups never run, such as a dev server', () => {
		const items = attentionItems(
			signals({ backupAge: false, backup: { lastAt: ago(72), failingSince: null, needsSignIn: false } })
		);
		expect(items).toEqual([]);
	});

	it('flags Google needing signing in again, folding in what that stops', () => {
		const items = attentionItems(
			signals({
				googleSignInEnded: ago(11),
				sources: [failing('Calendar', ago(10), new SignInNeeded()), fine('Weather')],
				backup: { lastAt: ago(20), failingSince: ago(6), needsSignIn: true }
			})
		);
		expect(items.map((i) => [i.kind, i.level, i.since])).toEqual([['google-sign-in', 'red', ago(11)]]);
	});

	it.each([
		[69.9, []],
		[70, [['temperature', 'amber']]],
		[79.9, [['temperature', 'amber']]],
		[80, [['temperature', 'red']]]
	])('at %s °C, the hour’s highest, the Pi is %j', (highest, expected) => {
		const items = attentionItems(
			signals({
				temperature: {
					highest,
					warmSince: highest >= 70 ? ago(0.5) : null,
					hotSince: highest >= 80 ? ago(0.25) : null
				}
			})
		);
		expect(items.map((i) => [i.kind, i.level])).toEqual(expected);
	});

	it('says the car’s range is left out when Škoda fails, as it doesn’t show an old one (AB#221)', () => {
		const items = attentionItems(signals({ sources: [fine('Weather'), failing('Škoda', ago(2))] }));
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			what: 'Škoda isn’t updating',
			means: expect.stringContaining('range is left out')
		});
	});

	it('says how warm, and since when it has been warm or hot', () => {
		const warm = attentionItems(signals({ temperature: { highest: 74, warmSince: ago(0.5), hotSince: null } }));
		expect(warm[0]).toMatchObject({ what: 'The Pi is warm: 74 °C', since: ago(0.5) });
		const hot = attentionItems(signals({ temperature: { highest: 82.5, warmSince: ago(0.5), hotSince: ago(0.25) } }));
		expect(hot[0]).toMatchObject({ what: 'The Pi is hot: 82.5 °C', since: ago(0.25) });
	});

	it('puts the worst first, then the oldest', () => {
		const items = attentionItems(
			signals({
				temperature: { highest: 74, warmSince: ago(30), hotSince: null },
				sources: [failing('Weather', ago(1)), failing('Octopus', ago(3)), fine('Calendar')]
			})
		);
		expect(items.map((i) => i.kind)).toEqual(['source:Octopus', 'source:Weather', 'temperature']);
	});

	describe('internet drops (AB#72)', () => {
		const drops = (count: number, since = ago(0.75)) => ({ count, since });

		it('flags 2 or more drops in the last hour in amber, saying how many, since the first of the run', () => {
			const items = attentionItems(signals({ sources: [fine('Calendar'), fine('Weather')], drops: drops(3) }));
			expect(items).toEqual([
				{
					kind: 'internet-drops',
					level: 'amber',
					what: 'The internet keeps dropping',
					means: '3 short drops. The screen may be a minute or two behind.',
					todo: 'Check the network cable and the router. On the Pi, check Energy-Efficient Ethernet is off: ethtool --show-eee eth0.',
					since: ago(0.75)
				}
			]);
		});

		it('leaves a single drop alone, or none in the last hour', () => {
			expect(attentionItems(signals({ drops: drops(1) }))).toEqual([]);
			expect(attentionItems(signals({ drops: null }))).toEqual([]);
		});

		it('hides while “Can’t reach the internet” shows, so one problem is never two items', () => {
			const items = attentionItems(
				signals({ sources: [failing('Calendar', ago(1.2)), failing('Weather', ago(1.5))], drops: drops(4) })
			);
			expect(items.map((i) => i.kind)).toEqual(['internet']);
		});

		it('goes away by itself an hour after the last drop', () => {
			const log = createDropLog();
			const dropAt = (ms: number) =>
				['Calendar', 'Weather', 'Nest'].forEach((source) => log.failed(source, new TimedOut(false, 10_000, null), ms));
			const first = NOW.getTime() - 0.5 * HOUR;
			dropAt(first);
			dropAt(NOW.getTime());
			const at = (ms: number) => attentionItems(signals({ now: new Date(ms), drops: log.recent(ms) }));
			expect(at(NOW.getTime()).map((i) => [i.kind, i.since])).toEqual([
				['internet-drops', new Date(first).toISOString()]
			]);
			expect(at(NOW.getTime() + HOUR - 1000).map((i) => i.kind)).toEqual(['internet-drops']);
			expect(at(NOW.getTime() + HOUR + 1000)).toEqual([]);
		});
	});
});
