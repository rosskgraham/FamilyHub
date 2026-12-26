import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataPath } from './paths.ts';
import { migrate } from './sqlite.ts';

// The Hub's own database, hub.db (ADR 0006 and ADR 0012): the Chores' record, the Household and the settings chosen
// at the Hub, backed up together every night.

// Each step brings the database up to the next version; `user_version` says how far it's got. Never change one that
// has shipped: add another.
export const MIGRATIONS = [
	`CREATE TABLE chore_events (
		id INTEGER PRIMARY KEY,
		at TEXT NOT NULL,
		day TEXT NOT NULL,
		child TEXT NOT NULL,
		chore TEXT NOT NULL,
		routine TEXT NOT NULL,
		ticked INTEGER NOT NULL,
		stars INTEGER NOT NULL
	);
	CREATE INDEX chore_events_day ON chore_events (day);`,
	// The Household's Members, in the order they're shown. An id never changes, so a rename keeps their Calendar and
	// Stars. Settings are JSON values by name, such as the Calendar choices and the Chores' setup.
	`CREATE TABLE members (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		colour TEXT NOT NULL,
		initial TEXT,
		position INTEGER NOT NULL
	);
	CREATE TABLE settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);`,
	// Word of the day's goes, one row per go, by the day of the word and the Member who made it.
	`CREATE TABLE word_goes (
		id INTEGER PRIMARY KEY,
		day TEXT NOT NULL,
		member TEXT NOT NULL,
		word TEXT NOT NULL,
		at TEXT NOT NULL
	);
	CREATE INDEX word_goes_day ON word_goes (day);`,
	// Number of the day's steps, one row per step, taken out again by Undo and Start again; and how each Member's game
	// ended, with the number they finished on.
	`CREATE TABLE number_steps (
		id INTEGER PRIMARY KEY,
		day TEXT NOT NULL,
		member TEXT NOT NULL,
		a INTEGER NOT NULL,
		op TEXT NOT NULL,
		b INTEGER NOT NULL,
		at TEXT NOT NULL
	);
	CREATE INDEX number_steps_day ON number_steps (day);
	CREATE TABLE number_results (
		day TEXT NOT NULL,
		member TEXT NOT NULL,
		value INTEGER NOT NULL,
		at TEXT NOT NULL,
		PRIMARY KEY (day, member)
	);`,
	// Ideas and bugs sent from the Ideas tab (AB#116): who sent it, and once the backend has put it on the board, its
	// card's id, the column it's in and when it moved there. Each is deleted a while after it's done or removed.
	`CREATE TABLE ideas (
		id INTEGER PRIMARY KEY,
		sender TEXT NOT NULL,
		sender_name TEXT NOT NULL,
		kind TEXT NOT NULL,
		part TEXT,
		text TEXT NOT NULL,
		at TEXT NOT NULL,
		card_id INTEGER UNIQUE,
		board_column TEXT,
		moved_at TEXT
	);`,
	// Me too (AB#117): who's backing which idea, once each, with their name then; and the count last sent to the idea's
	// card, so a count that couldn't be sent goes later, and only the latest.
	`CREATE TABLE idea_backers (
		idea INTEGER NOT NULL,
		member TEXT NOT NULL,
		name TEXT NOT NULL,
		at TEXT NOT NULL,
		PRIMARY KEY (idea, member)
	);
	ALTER TABLE ideas ADD COLUMN votes_sent INTEGER NOT NULL DEFAULT 0;`,
	// The photos the Hub keeps a copy of (AB#145, ADR 0019), each with its file in the data folder's photos folder. A
	// deleted one stays, hidden, so Undo works offline, until the backend says it's purged. The catch-up's counter is
	// the setting photosSeq.
	`CREATE TABLE photos (
		id TEXT PRIMARY KEY,
		taken_at TEXT,
		added_by TEXT NOT NULL,
		added_at TEXT NOT NULL,
		width INTEGER NOT NULL,
		height INTEGER NOT NULL,
		deleted INTEGER NOT NULL
	);`,
	// Kitchen timers (AB#151): each one's length, name and end time. A finished timer stays until it's stopped.
	`CREATE TABLE timers (
		id INTEGER PRIMARY KEY,
		minutes INTEGER NOT NULL,
		name TEXT,
		ends_at TEXT NOT NULL
	);`,
	// Alarms (AB#153): a UK wall-clock time, the days it repeats on (0 Monday to 6 Sunday, none meaning once), a name,
	// whether it's on, and when it next rings.
	`CREATE TABLE alarms (
		id INTEGER PRIMARY KEY,
		time TEXT NOT NULL,
		days TEXT NOT NULL,
		name TEXT,
		enabled INTEGER NOT NULL,
		next_at TEXT
	);`,
	// Stop the clock's tries (AB#132), one row per try, by the day of the target time and the Member who made it, with
	// the time in hundredths of a second.
	`CREATE TABLE clock_tries (
		id INTEGER PRIMARY KEY,
		day TEXT NOT NULL,
		member TEXT NOT NULL,
		time INTEGER NOT NULL,
		at TEXT NOT NULL
	);
	CREATE INDEX clock_tries_day ON clock_tries (day);`,
	// Snake (AB#203): each Member's best score on each day, and when they got it. A score of 0 isn't kept.
	`CREATE TABLE snake_scores (
		day TEXT NOT NULL,
		member TEXT NOT NULL,
		score INTEGER NOT NULL,
		at TEXT NOT NULL,
		PRIMARY KEY (day, member)
	);`
];

/** Opens the database at `path`, creating and upgrading it as needed. `:memory:` keeps it in memory. */
export function openHubDatabase(path: string): DatabaseSync {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	// The write-ahead log and full syncing mean a power cut can't leave the data half-written.
	db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
	migrate(db, MIGRATIONS);
	return db;
}

const DATABASE = 'hub.db';
let hub: DatabaseSync | undefined;

/** The Hub's database, opened on first use and kept open. */
export function hubDatabase(): DatabaseSync {
	return (hub ??= openHubDatabase(dataPath(DATABASE)));
}

/** A setting's value, or undefined if it's never been set. */
export function getSetting<T>(db: DatabaseSync, key: string): T | undefined {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
	return row ? (JSON.parse(row.value) as T) : undefined;
}

/** Sets a setting, or clears it when `value` is undefined. */
export function setSetting(db: DatabaseSync, key: string, value: unknown): void {
	if (value === undefined) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
	else
		db.prepare(
			'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
		).run(key, JSON.stringify(value));
}
