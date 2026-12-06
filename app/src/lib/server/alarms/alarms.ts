import type { DatabaseSync } from 'node:sqlite';
import { ALARM_CLEAR_MS, MAX_ALARMS, SNOOZE_MS, nextRing, type Alarm } from '#lib/alarms.ts';
import { transaction } from '../sqlite.ts';

// Alarms (AB#153), kept in the Hub's database (ADR 0006): each one's time, days, name, whether it's on, and when it
// next rings. `next_at` is also when it's ringing, until Stop moves it on (or switches a once alarm off), +5 min
// moves it five minutes later, or 30 minutes pass and it moves on by itself, as a finished timer clears (AB#152).

interface Row {
	id: number;
	time: string;
	days: string;
	name: string | null;
	enabled: number;
	next_at: string | null;
}

const toAlarm = (row: Row): Alarm => ({
	id: row.id,
	time: row.time,
	days: row.days ? row.days.split(',').map(Number) : [],
	name: row.name,
	enabled: row.enabled === 1,
	nextAt: row.next_at
});

export interface AlarmSettings {
	time: string;
	days: number[];
	name: string | null;
}

export interface Alarms {
	/** Every alarm, by time of day. */
	list(): Alarm[];
	/** Adds one, switched on, or 'limit' when there are already 20. */
	create(settings: AlarmSettings): Alarm | 'limit';
	/** Changes some of an alarm's settings or switches it on or off; null if it's gone. */
	update(id: number, changes: Partial<AlarmSettings> & { enabled?: boolean }): Alarm | null;
	/** Deletes it; false if it's already gone. */
	remove(id: number): boolean;
	/** Stops it ringing: a repeating alarm waits for its next day, a once alarm switches off. Null if it's gone. */
	stop(id: number): Alarm | null;
	/** Rings again in 5 minutes. Null if it's gone. */
	snooze(id: number): Alarm | null;
}

export function createAlarms({ db, clock }: { db: DatabaseSync; clock: () => Date }): Alarms {
	const get = (id: number) => db.prepare('SELECT * FROM alarms WHERE id = ?').get(id) as Row | undefined;
	const iso = (date: Date) => date.toISOString();

	/** Moves an alarm that has rung on: to its next day, or off if it was once. */
	function moveOn(row: Row, after: Date) {
		const days = row.days ? row.days.split(',').map(Number) : [];
		if (days.length === 0) db.prepare('UPDATE alarms SET enabled = 0, next_at = NULL WHERE id = ?').run(row.id);
		else db.prepare('UPDATE alarms SET next_at = ? WHERE id = ?').run(iso(nextRing(row.time, days, after)), row.id);
	}

	const list = () =>
		transaction(db, () => {
			// One nobody stopped clears itself 30 minutes after it rang.
			const cutoff = iso(new Date(clock().getTime() - ALARM_CLEAR_MS));
			const stale = db
				.prepare('SELECT * FROM alarms WHERE enabled = 1 AND next_at <= ?')
				.all(cutoff) as unknown as Row[];
			for (const row of stale) moveOn(row, clock());
			return (db.prepare('SELECT * FROM alarms ORDER BY time, id').all() as unknown as Row[]).map(toAlarm);
		});

	return {
		list,
		create({ time, days, name }) {
			return transaction(db, () => {
				const { count } = db.prepare('SELECT COUNT(*) AS count FROM alarms').get() as { count: number };
				if (count >= MAX_ALARMS) return 'limit' as const;
				const { lastInsertRowid } = db
					.prepare('INSERT INTO alarms (time, days, name, enabled, next_at) VALUES (?, ?, ?, 1, ?)')
					.run(time, days.join(','), name, iso(nextRing(time, days, clock())));
				return toAlarm(get(Number(lastInsertRowid))!);
			});
		},
		update(id, changes) {
			return transaction(db, () => {
				const row = get(id);
				if (!row) return null;
				const time = changes.time ?? row.time;
				const days = changes.days ?? (row.days ? row.days.split(',').map(Number) : []);
				const name = changes.name === undefined ? row.name : changes.name;
				const enabled = changes.enabled ?? row.enabled === 1;
				db.prepare('UPDATE alarms SET time = ?, days = ?, name = ?, enabled = ?, next_at = ? WHERE id = ?').run(
					time,
					days.join(','),
					name,
					enabled ? 1 : 0,
					enabled ? iso(nextRing(time, days, clock())) : null,
					id
				);
				return toAlarm(get(id)!);
			});
		},
		remove(id) {
			return Number(db.prepare('DELETE FROM alarms WHERE id = ?').run(id).changes) > 0;
		},
		stop(id) {
			return transaction(db, () => {
				const row = get(id);
				if (!row) return null;
				// Moves on from when it rang, so a Stop that reaches the server early still skips this one.
				if (row.enabled === 1 && row.next_at)
					moveOn(row, new Date(Math.max(clock().getTime(), new Date(row.next_at).getTime())));
				return toAlarm(get(id)!);
			});
		},
		snooze(id) {
			return transaction(db, () => {
				const row = get(id);
				if (!row) return null;
				if (row.enabled === 1)
					db.prepare('UPDATE alarms SET next_at = ? WHERE id = ?').run(
						iso(new Date(clock().getTime() + SNOOZE_MS)),
						id
					);
				return toAlarm(get(id)!);
			});
		}
	};
}
