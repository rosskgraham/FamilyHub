// What needs Ross (AB#71): one list, built here, that both the count on the Settings cog and Settings' Needs attention
// card show, so they always agree. Each kind of item is one check below; a new kind is one more check, with no change
// to the cog or the card. Items go away by themselves once the problem does: there's nothing to dismiss.
import { dev } from '$app/env';
import { CALENDAR_SOURCE } from '$app/env/private';
import { worstFirst, type AttentionItem } from '#lib/attention.ts';
import { HOT_C, THROTTLE_C, WARM_C } from '#lib/pi-temperature.ts';
import { NEEDS_ROSS_MS as BACKUP_NEEDS_ROSS_MS, readBackupStatus, type BackupStatus } from './backup/index.ts';
import { recentDrops, type RecentDrops } from './drops.ts';
import { orElse } from './fallback.ts';
import { googleSignInEnded } from './google/auth.ts';
import { SignInNeeded } from './google/errors.ts';
import { now } from './now.ts';
import { temperatureLastHour, type LastHour } from './pi-temperature.ts';
import { sourceHealth, type SourceHealth } from './sync.ts';

/** Everything the checks look at. */
export interface Signals {
	now: Date;
	/** Every source the Hub fetches, from lib/server/sync.ts. */
	sources: SourceHealth[];
	backup: BackupStatus | null;
	/** Since when Google has said the Household's sign-in has ended, or null. */
	googleSignInEnded: string | null;
	temperature: LastHour | null;
	/** Whether the backup's age counts: not on a dev server, which never backs up. */
	backupAge: boolean;
	/** The current run of short internet drops, from lib/server/drops.ts, or null. */
	drops: RecentDrops | null;
}

// The sources that use the Household's Google sign-in, which the Google item covers once it has ended.
const GOOGLE_SOURCES = new Set(['Calendar', 'To-dos']);

/** What to do when a source has failed for an hour, by its name in lib/server/sync.ts. */
const sourceTodo: Record<string, string> = {
	Calendar: 'Check Google under Household and Google, then the Hub’s log.',
	'To-dos': 'Check Google under Household and Google, then the Hub’s log.',
	'Shopping list': 'Check the Hub’s backend in Azure, then the Hub’s log.',
	Meals: 'Check the Hub’s backend in Azure, then the Hub’s log.',
	Weather: 'Open-Meteo may be down: it usually comes back by itself. Otherwise see the Hub’s log.',
	Octopus: 'Check the Octopus account and API key, then the Hub’s log.',
	Zappi: 'Check the Zappi’s hub is on and online in the myenergi app, then the Hub’s log.',
	Škoda: 'Check the car’s API key in the MyŠkoda app, then the Hub’s log.',
	Nest: 'Check the thermostat is online in the Google Home app, then the Hub’s log.'
};

// What a source failing means, where it isn't that the Hub shows what it last had.
const sourceMeans: Record<string, string> = {
	Škoda: 'It has failed for over an hour, so the car’s range is left out.'
};

type Check = (s: Signals) => AttentionItem[];

/** Every source failing together for an hour is the internet, not one problem per source. */
function allFailing(s: Signals): boolean {
	return s.sources.length > 1 && s.sources.every((source) => source.needsRoss !== null);
}

const googleSignIn: Check = (s) =>
	s.googleSignInEnded
		? [
				{
					kind: 'google-sign-in',
					level: 'red',
					what: 'Google needs signing in again',
					means: 'The Calendars, To-dos and backup aren’t updating.',
					todo: 'Hold to change under Household and Google, then sign in.',
					since: s.googleSignInEnded
				}
			]
		: [];

const internet: Check = (s) => {
	if (!allFailing(s)) return [];
	const since = s.sources.map((source) => source.needsRoss!).sort()[0]!;
	return [
		{
			kind: 'internet',
			level: 'red',
			what: 'Can’t reach the internet',
			means: 'Everything is showing what it last had.',
			todo: 'Check the router, then the Hub’s network cable.',
			since
		}
	];
};

// Two drops within an hour of each other, and it stays until an hour without one (AB#72).
const DROPS_TO_SHOW = 2;

const drops: Check = (s) => {
	// A drop that lasts an hour is the internet being down, which the internet item says.
	if (!s.drops || s.drops.count < DROPS_TO_SHOW || allFailing(s)) return [];
	return [
		{
			kind: 'internet-drops',
			level: 'amber',
			what: 'The internet keeps dropping',
			means: `${s.drops.count} short drops. The screen may be a minute or two behind.`,
			todo: 'Check the network cable and the router. On the Pi, check Energy-Efficient Ethernet is off: ethtool --show-eee eth0.',
			since: s.drops.since
		}
	];
};

const sources: Check = (s) => {
	if (allFailing(s)) return [];
	return s.sources
		.filter((source) => source.needsRoss !== null)
		.filter(
			(source) => !(s.googleSignInEnded && GOOGLE_SOURCES.has(source.source) && source.error instanceof SignInNeeded)
		)
		.map((source) => ({
			kind: `source:${source.source}`,
			level: 'red',
			what: `${source.source} isn’t updating`,
			means: sourceMeans[source.source] ?? 'It has failed for over an hour, so it’s showing what it last had.',
			todo: sourceTodo[source.source] ?? 'See the Hub’s log.',
			since: source.needsRoss!
		}));
};

const backup: Check = (s) => {
	const status = s.backup;
	if (!status) return [];
	if (status.needsSignIn) {
		// Signing Google in again fixes both.
		if (s.googleSignInEnded) return [];
		return [
			{
				kind: 'backup-sign-in',
				level: 'red',
				what: 'The backup needs signing in again',
				means: 'The Chores aren’t being backed up to Google Drive.',
				todo: 'Hold to change under Household and Google, then sign in.',
				since: status.failingSince ?? s.now.toISOString()
			}
		];
	}
	const last = status.lastAt ?? status.failingSince;
	if (!s.backupAge || !last || s.now.getTime() - Date.parse(last) < BACKUP_NEEDS_ROSS_MS) return [];
	return [
		{
			kind: 'backup-overdue',
			level: 'red',
			what: 'No Chores backup for 2 days',
			means: 'The Chores are the one thing the Hub can’t fetch again.',
			todo: 'See Backup under Household and Google for why.',
			since: last
		}
	];
};

const temperature: Check = (s) => {
	const t = s.temperature;
	if (!t || t.highest < WARM_C) return [];
	const hot = t.highest >= HOT_C;
	return [
		{
			kind: 'temperature',
			level: hot ? 'red' : 'amber',
			what: `The Pi is ${hot ? 'hot' : 'warm'}: ${t.highest} °C`,
			means: hot
				? `The highest in the last hour. Close to ${THROTTLE_C} °C, where it slows itself down.`
				: `The highest in the last hour. Fine for now. From ${HOT_C} °C it slows itself down and needs a fan.`,
			todo: hot ? 'Add a fan, or give it more air.' : 'Nothing yet: keep an eye on it.',
			since: (hot ? t.hotSince : t.warmSince) ?? s.now.toISOString()
		}
	];
};

const checks: Check[] = [googleSignIn, internet, drops, sources, backup, temperature];

/** Everything that needs Ross, worst first, then the oldest. */
export function attentionItems(signals: Signals): AttentionItem[] {
	return worstFirst(checks.flatMap((check) => check(signals)));
}

/** Sample lists for the screenshot tests and the mockups' screens, with sample data only: `?attention=<name>`. */
const samplePreviews: Record<string, (at: Date) => AttentionItem[]> = {
	// Mockups A and B: Google ended last night, and the Pi warm this morning.
	'sign-in': (at) =>
		attentionItems({
			now: at,
			sources: [],
			backup: null,
			googleSignInEnded: new Date(at.getTime() - (11 * 60 + 1) * 60_000).toISOString(),
			temperature: { highest: 74, warmSince: new Date(at.getTime() - 35 * 60_000).toISOString(), hotSince: null },
			backupAge: true,
			drops: null
		}),
	// Mockup C: every source failing since 07:02.
	offline: (at) => {
		const since = new Date(at.getTime() - 73 * 60_000).toISOString();
		const failing = (source: string) => ({ source, needsRoss: since, error: new Error('offline') });
		return attentionItems({
			now: at,
			sources: ['Calendar', 'Weather', 'Nest'].map(failing),
			backup: null,
			googleSignInEnded: null,
			temperature: null,
			backupAge: true,
			drops: null
		});
	},
	// Three short drops since 07:40 (AB#72), a row like mockup E's.
	drops: (at) =>
		attentionItems({
			now: at,
			sources: [],
			backup: null,
			googleSignInEnded: null,
			temperature: null,
			backupAge: true,
			drops: { count: 3, since: new Date(at.getTime() - 35 * 60_000).toISOString() }
		}),
	// Mockups D and E: only the Pi warm.
	warm: (at) =>
		attentionItems({
			now: at,
			sources: [],
			backup: null,
			googleSignInEnded: null,
			temperature: { highest: 74, warmSince: new Date(at.getTime() - 35 * 60_000).toISOString(), hotSince: null },
			backupAge: true,
			drops: null
		})
};

/** What needs Ross now, for every page: the cog's count and Settings' card. Nothing, if working it out breaks. */
export function loadAttention(preview?: string | null): Promise<AttentionItem[]> {
	return orElse(
		'Needs attention',
		async () => {
			if (CALENDAR_SOURCE === 'sample' && preview && Object.hasOwn(samplePreviews, preview))
				return samplePreviews[preview]!(now());
			return attentionItems({
				now: new Date(),
				sources: sourceHealth(),
				backup: await readBackupStatus(),
				googleSignInEnded: googleSignInEnded(),
				temperature: temperatureLastHour(),
				backupAge: !dev,
				drops: recentDrops()
			});
		},
		[]
	);
}
