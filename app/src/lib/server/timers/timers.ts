import type { DatabaseSync } from 'node:sqlite';
import { MAX_TIMERS, RING_CLEAR_MS, soonestFirst, type Timer } from '#lib/timers.ts';
import { transaction } from '../sqlite.ts';

// Kitchen timers (AB#151), kept in the Hub's database (ADR 0006) as each one's length, name and end time, so a reload,
// a release or a restart of Chromium or the Hub's server loses none. The page counts down from the end time.

interface Row {
	id: number;
	minutes: number;
	name: string | null;
	ends_at: string;
}

const toTimer = (row: Row): Timer => ({ id: row.id, minutes: row.minutes, name: row.name, endsAt: row.ends_at });

export interface Timers {
	/** Running and finished timers, soonest first. */
	list(): Timer[];
	/** Starts one, or 'limit' when 4 are already there. */
	start(minutes: number, name: string | null): Timer | 'limit';
	/** Adds a minute, or counts a minute from now for one that has finished. Null if it's gone. */
	addMinute(id: number): Timer | null;
	/** Removes it; false if it's already gone. */
	stop(id: number): boolean;
}

export function createTimers({ db, clock }: { db: DatabaseSync; clock: () => Date }): Timers {
	const get = (id: number) => db.prepare('SELECT * FROM timers WHERE id = ?').get(id) as Row | undefined;
	// A finished timer nobody stopped clears itself 30 minutes after it finished (AB#152).
	const list = () => {
		db.prepare('DELETE FROM timers WHERE ends_at <= ?').run(new Date(clock().getTime() - RING_CLEAR_MS).toISOString());
		return soonestFirst((db.prepare('SELECT * FROM timers').all() as unknown as Row[]).map(toTimer));
	};
	return {
		list,
		start(minutes, name) {
			return transaction(db, () => {
				const { count } = db.prepare('SELECT COUNT(*) AS count FROM timers').get() as { count: number };
				if (count >= MAX_TIMERS) return 'limit' as const;
				const endsAt = new Date(clock().getTime() + minutes * 60_000).toISOString();
				const { lastInsertRowid } = db
					.prepare('INSERT INTO timers (minutes, name, ends_at) VALUES (?, ?, ?)')
					.run(minutes, name, endsAt);
				return toTimer(get(Number(lastInsertRowid))!);
			});
		},
		addMinute(id) {
			return transaction(db, () => {
				const row = get(id);
				if (!row) return null;
				const from = Math.max(new Date(row.ends_at).getTime(), clock().getTime());
				db.prepare('UPDATE timers SET minutes = minutes + 1, ends_at = ? WHERE id = ?').run(
					new Date(from + 60_000).toISOString(),
					id
				);
				return toTimer(get(id)!);
			});
		},
		stop(id) {
			return Number(db.prepare('DELETE FROM timers WHERE id = ?').run(id).changes) > 0;
		}
	};
}
