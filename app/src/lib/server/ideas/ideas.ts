import type { DatabaseSync } from 'node:sqlite';
import {
	canBack,
	checkDue,
	expired,
	leftToday,
	mostWantedFirst,
	type Backer,
	type Idea,
	type IdeaKind
} from '#lib/ideas.ts';
import type { SleepSchedule } from '#lib/sleep.ts';
import { BackendRequestFailed, type BackendRequest } from '../backend/auth.ts';
import { howLong, whyFailed } from '../logs.ts';

// The Hub's ideas (AB#116), kept in its own database (ADR 0006) and sent through the backend's /ideas (AB#115), which
// puts each on the board as a card in Idea. One that can't be sent waits, Not sent yet, and goes later. Who sent it goes
// to the backend for the card, which is on the private board, and never into the repo. Me too (AB#117) is kept here
// too, and each idea's count goes to its card, waiting like an idea when the backend can't be reached.

export interface NewIdea {
	sender: string;
	senderName: string;
	kind: IdeaKind;
	part: string | null;
	text: string;
}

/** Sent and on the board; waiting to be sent; or turned down, as that person has sent 3 today. */
export type SendResult = 'sent' | 'waiting' | 'limit';

/** Backed or taken back; no such idea; it's their own idea; or it can't be backed now: not on the board yet, or being built. */
export type BackResult = 'done' | 'unknown' | 'own' | 'closed';

export interface IdeasOptions {
	db: DatabaseSync;
	/** The backend, or null while the Hub has none. */
	api: () => BackendRequest | null;
	clock?: () => Date;
}

export interface Ideas {
	/** Every idea still shown, the most backed first, then the newest. Ones Removed a week, or Done two, are deleted first. */
	list(): Idea[];
	/** Saves the idea and tries to send it, with anything waiting before it. */
	send(idea: NewIdea): Promise<SendResult>;
	/**
	 * Says Me too to someone else's idea, or takes it back, then sends its new count to the card, or keeps it for later.
	 * Each person backs an idea once.
	 */
	setBacking(id: number, backer: Backer, backing: boolean): Promise<BackResult>;
	/** Sends what's waiting, oldest first, stopping at the first the backend can't take, then any counts not sent. */
	sendWaiting(): Promise<void>;
	/** Sends what's waiting, then reads where every idea is from the backend. */
	check(): Promise<void>;
	/** Checks, if it's been 15 minutes and it isn't Sleep hours. Safe to call as often as liked. */
	tick(sleep: SleepSchedule): Promise<void>;
}

interface Row {
	id: number;
	sender: string;
	sender_name: string;
	kind: IdeaKind;
	part: string | null;
	text: string;
	at: string;
	card_id: number | null;
	board_column: string | null;
	moved_at: string | null;
	votes_sent: number;
}

const fromRow = (r: Row, backers: Backer[]): Idea => ({
	id: r.id,
	sender: r.sender,
	senderName: r.sender_name,
	kind: r.kind,
	part: r.part,
	text: r.text,
	at: r.at,
	cardId: r.card_id,
	column: r.board_column,
	movedAt: r.moved_at,
	backers
});

interface IdeaShown {
	id: number;
	column: string;
	state_changed_at: string;
}

export function createIdeas({ db, api, clock = () => new Date() }: IdeasOptions): Ideas {
	const all = db.prepare('SELECT * FROM ideas ORDER BY at DESC, id DESC');
	const insert = db.prepare(
		'INSERT INTO ideas (sender, sender_name, kind, part, text, at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id'
	);
	const waiting = db.prepare('SELECT * FROM ideas WHERE card_id IS NULL ORDER BY id');
	const setCard = db.prepare('UPDATE ideas SET card_id = ?, board_column = ?, moved_at = ? WHERE id = ?');
	const moved = db.prepare('UPDATE ideas SET board_column = ?, moved_at = ? WHERE card_id = ?');
	const remove = db.prepare('DELETE FROM ideas WHERE id = ?');
	const allBackers = db.prepare('SELECT idea, member, name FROM idea_backers ORDER BY at, rowid');
	const back = db.prepare('INSERT OR IGNORE INTO idea_backers (idea, member, name, at) VALUES (?, ?, ?, ?)');
	const takeBack = db.prepare('DELETE FROM idea_backers WHERE idea = ? AND member = ?');
	const forget = db.prepare('DELETE FROM idea_backers WHERE idea = ?');
	const one = db.prepare('SELECT * FROM ideas WHERE id = ?');
	const countsToSend = db.prepare(
		`SELECT ideas.id, card_id, (SELECT count(*) FROM idea_backers WHERE idea = ideas.id) AS count FROM ideas
		 WHERE card_id IS NOT NULL AND count != votes_sent ORDER BY ideas.id`
	);
	const countSent = db.prepare('UPDATE ideas SET votes_sent = ? WHERE id = ?');

	// One send or check at a time, so an idea waiting is never sent twice.
	let busy: Promise<unknown> = Promise.resolve();
	function serially<T>(task: () => Promise<T>): Promise<T> {
		const result = busy.then(task);
		busy = result.catch(() => undefined);
		return result;
	}

	// One log line when the backend starts failing, and one when it works again, rather than one every 15 minutes.
	let failingSince: number | null = null;
	function failed(e: unknown) {
		if (failingSince !== null) return;
		failingSince = clock().getTime();
		console.error(`Ideas: can't reach the backend, since ${clock().toISOString()}:`, whyFailed(e));
	}
	function worked() {
		if (failingSince === null) return;
		console.info(`Ideas: reaching the backend again after ${howLong(clock().getTime() - failingSince)}`);
		failingSince = null;
	}

	function rows(): Idea[] {
		const backers = new Map<number, Backer[]>();
		for (const b of allBackers.all() as unknown as { idea: number; member: string; name: string }[]) {
			const list = backers.get(b.idea) ?? [];
			list.push({ member: b.member, name: b.name });
			backers.set(b.idea, list);
		}
		return (all.all() as unknown as Row[]).map((r) => fromRow(r, backers.get(r.id) ?? []));
	}

	async function sendEach(): Promise<void> {
		const request = api();
		if (!request) return;
		for (const row of waiting.all() as unknown as Row[]) {
			const body = { kind: row.kind, text: row.text, sender: row.sender_name, ...(row.part && { part: row.part }) };
			try {
				const { id } = await request<{ id: number }>('POST', '/ideas', body);
				setCard.run(id, 'Idea', clock().toISOString(), row.id);
				worked();
			} catch (e) {
				failed(e);
				return;
			}
		}
	}

	// Each idea's count, where it's changed since it was last sent. Only the latest is ever sent.
	async function sendCounts(): Promise<void> {
		const request = api();
		if (!request) return;
		for (const { id, card_id, count } of countsToSend.all() as { id: number; card_id: number; count: number }[]) {
			try {
				await request('PUT', `/ideas/${card_id}/votes`, { count });
				countSent.run(count, id);
				worked();
			} catch (e) {
				// The card's gone, or the count can't be taken: trying again won't help.
				if (e instanceof BackendRequestFailed && (e.status === 404 || e.status === 422)) {
					console.error(`Ideas: card ${card_id} won't take its Me too count:`, whyFailed(e));
					countSent.run(count, id);
					continue;
				}
				failed(e);
				return;
			}
		}
	}

	async function sendAll(): Promise<void> {
		await sendEach();
		await sendCounts();
	}

	async function readBoard(): Promise<void> {
		const request = api();
		if (!request) return;
		try {
			const { ideas } = await request<{ ideas: IdeaShown[] }>('GET', '/ideas');
			for (const shown of ideas) moved.run(shown.column, shown.state_changed_at, shown.id);
			worked();
		} catch (e) {
			failed(e);
		}
	}

	let lastCheck: number | null = null;
	const check = () =>
		serially(async () => {
			lastCheck = clock().getTime();
			await sendAll();
			await readBoard();
		});

	return {
		list() {
			const now = clock();
			const shown: Idea[] = [];
			for (const idea of rows()) {
				if (expired(idea, now)) {
					remove.run(idea.id);
					forget.run(idea.id);
				} else shown.push(idea);
			}
			return shown.sort(mostWantedFirst);
		},
		async send(idea) {
			if (leftToday(rows(), idea.sender, clock()) === 0) return 'limit';
			const { id } = insert.get(
				idea.sender,
				idea.senderName,
				idea.kind,
				idea.kind === 'bug' ? idea.part : null,
				idea.text,
				clock().toISOString()
			) as { id: number };
			await serially(sendAll);
			return rows().find((r) => r.id === id)?.cardId == null ? 'waiting' : 'sent';
		},
		async setBacking(id, backer, backing) {
			const row = one.get(id) as unknown as Row | undefined;
			if (!row) return 'unknown';
			if (row.sender === backer.member) return 'own';
			if (!canBack(fromRow(row, []))) return 'closed';
			if (backing) back.run(id, backer.member, backer.name, clock().toISOString());
			else takeBack.run(id, backer.member);
			await serially(sendCounts);
			return 'done';
		},
		sendWaiting: () => serially(sendAll),
		check,
		async tick(sleep) {
			if (checkDue(clock(), lastCheck, sleep)) await check();
		}
	};
}
