import type { DatabaseSync } from 'node:sqlite';
import { checkDue, expired, leftToday, type Idea, type IdeaKind } from '#lib/ideas.ts';
import type { SleepSchedule } from '#lib/sleep.ts';
import type { BackendRequest } from '../backend/auth.ts';
import { howLong, whyFailed } from '../logs.ts';

// The Hub's ideas (AB#116), kept in its own database (ADR 0006) and sent through the backend's /ideas (AB#115), which
// puts each on the board as a card in Idea. One that can't be sent waits, Not sent yet, and goes later. Who sent it goes
// to the backend for the card, which is on the private board, and never into the repo.

export interface NewIdea {
	sender: string;
	senderName: string;
	kind: IdeaKind;
	part: string | null;
	text: string;
}

/** Sent and on the board; waiting to be sent; or turned down, as that person has sent 3 today. */
export type SendResult = 'sent' | 'waiting' | 'limit';

export interface IdeasOptions {
	db: DatabaseSync;
	/** The backend, or null while the Hub has none. */
	api: () => BackendRequest | null;
	clock?: () => Date;
}

export interface Ideas {
	/** Every idea still shown, newest first. Ones Removed a week, or Done two, are deleted first. */
	list(): Idea[];
	/** Saves the idea and tries to send it, with anything waiting before it. */
	send(idea: NewIdea): Promise<SendResult>;
	/** Sends what's waiting, oldest first, stopping at the first the backend can't take. */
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
}

const fromRow = (r: Row): Idea => ({
	id: r.id,
	sender: r.sender,
	senderName: r.sender_name,
	kind: r.kind,
	part: r.part,
	text: r.text,
	at: r.at,
	cardId: r.card_id,
	column: r.board_column,
	movedAt: r.moved_at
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

	const rows = () => (all.all() as unknown as Row[]).map(fromRow);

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
			await sendEach();
			await readBoard();
		});

	return {
		list() {
			const now = clock();
			const shown: Idea[] = [];
			for (const idea of rows()) {
				if (expired(idea, now)) remove.run(idea.id);
				else shown.push(idea);
			}
			return shown;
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
			await serially(sendEach);
			return rows().find((r) => r.id === id)?.cardId == null ? 'waiting' : 'sent';
		},
		sendWaiting: () => serially(sendEach),
		check,
		async tick(sleep) {
			if (checkDue(clock(), lastCheck, sleep)) await check();
		}
	};
}
