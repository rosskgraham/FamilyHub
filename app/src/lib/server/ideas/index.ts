import { CALENDAR_SOURCE } from '$app/env/private';
import { sampleHousehold, type Household } from '#lib/household.ts';
import type { Idea } from '#lib/ideas.ts';
import type { BackendRequest } from '../backend/auth.ts';
import { backend } from '../backend/index.ts';
import { configuredHousehold } from '../household.ts';
import { hubDatabase, openHubDatabase } from '../hub-db.ts';
import { now } from '../now.ts';
import { readSleepHours } from '../settings.ts';
import { createIdeas, type Ideas } from './ideas.ts';

export interface IdeasSetup {
	household: Household;
	ideas: Ideas;
	sample: boolean;
}

let real: Ideas | undefined;
let sample: Ideas | undefined;

/**
 * The real Household's ideas, in the Hub's database and sent through the backend, or, until the Household is set up,
 * the sample Household's, kept in memory with a pretend board, which reset when the app restarts. CALENDAR_SOURCE=sample
 * forces the sample.
 */
export async function ideasSetup(): Promise<IdeasSetup> {
	if (!sampleOnly()) {
		const { household, configured } = await configuredHousehold();
		if (configured) return { household, ideas: realIdeas(), sample: false };
	}
	sample ??= sampleIdeas();
	return { household: sampleHousehold, ideas: sample, sample: true };
}

const sampleOnly = () => CALENDAR_SOURCE === 'sample';

function realIdeas(): Ideas {
	return (real ??= createIdeas({ db: hubDatabase(), api: () => backend()?.request ?? null, clock: now }));
}

const CHECK_MS = 60_000;

/**
 * Every minute, sends what's waiting and reads where ideas are once it's been 15 minutes, outside Sleep hours. Only for
 * the real Household, once the Hub has a backend.
 */
export function startIdeaChecks(): void {
	setInterval(() => void checkIdeas(), CHECK_MS).unref();
	void checkIdeas();
}

async function checkIdeas(): Promise<void> {
	try {
		if (sampleOnly() || backend() === null || !(await configuredHousehold()).configured) return;
		await realIdeas().tick((await readSleepHours()).sleep);
	} catch (e) {
		console.error('Ideas: couldn’t check where ideas are:', e instanceof Error ? e.message : e);
	}
}

/** Sends ideas that waited for the internet, as soon as the backend's live updates connect again. */
export function sendWaitingIdeas(): void {
	if (real) void real.sendWaiting();
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The sample ideas, sent at times before `at`, where each is, and who's said Me too, as on the mockup's board A. */
export function sampleIdeaRows(at: Date): Omit<Idea, 'id'>[] {
	const ago = (ms: number) => new Date(at.getTime() - ms).toISOString();
	let card = 100;
	const on = (column: string, movedAgo: number) => ({ cardId: ++card, column, movedAt: ago(movedAgo) });
	const sam = { sender: 'sam', senderName: 'Sam' };
	const maya = { sender: 'maya', senderName: 'Maya' };
	const leo = { sender: 'leo', senderName: 'Leo' };
	const idea = { kind: 'idea' as const, part: null, backers: [] };
	const backedBy = (...ids: string[]) => ({
		backers: ids.map((member) => ({ member, name: member.charAt(0).toUpperCase() + member.slice(1) }))
	});
	return [
		{
			...maya,
			...idea,
			text: 'Count down the days to my birthday',
			at: ago(9 * DAY),
			...on('Done', 4 * DAY),
			...backedBy('leo')
		},
		{ ...leo, ...idea, text: 'Stars in the sky on the Evening theme', at: ago(6 * DAY), ...on('In review', DAY) },
		{
			...leo,
			...idea,
			text: 'Make the Hub play music really loud at night',
			at: ago(4 * DAY),
			...on('Removed', 3 * DAY)
		},
		{
			...leo,
			...idea,
			text: 'A game where you guess the animal from its noise, with a new animal every day',
			at: ago(2 * DAY),
			...on('Active', 12 * 60 * MINUTE),
			...backedBy('maya', 'sam', 'ross')
		},
		{
			...sam,
			...idea,
			text: 'Tell us a joke at breakfast',
			at: ago(40 * MINUTE),
			...on('Refined', 10 * MINUTE),
			...backedBy('leo', 'maya')
		},
		{
			...sam,
			kind: 'bug',
			part: 'Games',
			text: 'The number game said I was wrong but I got 605',
			at: ago(20 * MINUTE),
			...on('Idea', 20 * MINUTE),
			...backedBy('ross')
		},
		{
			...sam,
			...idea,
			text: 'A page with all our pets and when to feed them',
			at: ago(2 * MINUTE),
			cardId: null,
			column: null,
			movedAt: null
		}
	];
}

/** More sample ideas, with long ones, for `?ideas=many`: to see the list cut long ones and scroll. */
export function manySampleIdeas(at: Date): Idea[] {
	const texts = [
		'Can the Hub tell us when the ice cream van is coming down our road so we can get money ready in time',
		'A button that makes the whole screen go rainbow colours for one minute when it is somebody’s birthday today',
		'Show the moon',
		'When I finish my chores the stars should fly across the screen and make a whooshing noise like a rocket',
		'Let us pick our own colours'
	];
	return texts.map((text, i) => ({
		id: 1000 + i,
		sender: i % 2 ? 'leo' : 'maya',
		senderName: i % 2 ? 'Leo' : 'Maya',
		kind: 'idea',
		part: null,
		text,
		at: new Date(at.getTime() - (i + 3) * DAY).toISOString(),
		cardId: 900 + i,
		column: 'Idea',
		movedAt: new Date(at.getTime() - (i + 3) * DAY).toISOString(),
		backers: []
	}));
}

/** The sample ideas in a database in memory, and a pretend board that takes each one sent and puts it in Idea. */
function sampleIdeas(): Ideas {
	const db = openHubDatabase(':memory:');
	const insert = db.prepare(
		`INSERT INTO ideas (sender, sender_name, kind, part, text, at, card_id, board_column, moved_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
	);
	const back = db.prepare('INSERT INTO idea_backers (idea, member, name, at) VALUES (?, ?, ?, ?)');
	for (const r of sampleIdeaRows(now())) {
		const { id } = insert.get(r.sender, r.senderName, r.kind, r.part, r.text, r.at, r.cardId, r.column, r.movedAt) as {
			id: number;
		};
		for (const b of r.backers) back.run(id, b.member, b.name, r.at);
	}
	// The sample counts are already on the pretend board.
	db.exec('UPDATE ideas SET votes_sent = (SELECT count(*) FROM idea_backers WHERE idea = ideas.id)');
	let nextCard = 200;
	const board = (async (method: string, path: string) => {
		if (method === 'POST' && path === '/ideas') return { id: ++nextCard };
		if (method === 'PUT') return undefined;
		return { ideas: [] };
	}) as BackendRequest;
	return createIdeas({ db, api: () => board, clock: now });
}
