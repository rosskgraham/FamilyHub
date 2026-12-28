import type { DatabaseSync } from 'node:sqlite';
import type { Operator } from '#lib/number-game.ts';
import type { DayKey } from '#lib/time.ts';
import { openHubDatabase } from '../hub-db.ts';

// The Games' record in the Hub's database (ADR 0006): Word of the day's goes, Number of the day's steps and
// Stop the clock's tries, each saved as it's made, so a game carries on after a restart, and Snake's best scores.

export interface WordGo {
	day: DayKey;
	member: string;
	word: string;
	/** When it was made, as an ISO string. */
	at: string;
}

export interface NumberStepRow {
	day: DayKey;
	member: string;
	a: number;
	op: Operator;
	b: number;
	at: string;
}

export interface NumberResultRow {
	day: DayKey;
	member: string;
	/** The number the Member finished on. */
	value: number;
	at: string;
}

export interface ClockTry {
	day: DayKey;
	member: string;
	/** How long the clock ran, in hundredths of a second. */
	time: number;
	at: string;
}

export interface SnakeScore {
	day: DayKey;
	member: string;
	/** Fruit eaten in their best game that day. */
	score: number;
	at: string;
}

export interface GameStore {
	/** Every go on a day, oldest first. */
	goes(day: DayKey): WordGo[];
	/** Every go a Member has made, on every day, oldest first. */
	goesBy(member: string): WordGo[];
	record(go: WordGo): void;
	/** Number of the day's steps on a day, oldest first. */
	numberSteps(day: DayKey): NumberStepRow[];
	recordStep(step: NumberStepRow): void;
	/** Takes back a Member's last step on a day. */
	undoStep(day: DayKey, member: string): void;
	/** Takes back all of a Member's steps on a day. */
	clearSteps(day: DayKey, member: string): void;
	/** How each Member's Number of the day ended on a day. */
	numberResults(day: DayKey): NumberResultRow[];
	/** How every Number of the day a Member has finished ended, on every day. */
	numberResultsBy(member: string): NumberResultRow[];
	recordResult(result: NumberResultRow): void;
	/** Stop the clock's tries on a day, oldest first. */
	clockTries(day: DayKey): ClockTry[];
	/** Every try a Member has made, on every day, oldest first. */
	clockTriesBy(member: string): ClockTry[];
	recordTry(made: ClockTry): void;
	/** Each Member's best score at Snake on a day, for those who've played. */
	snakeScores(day: DayKey): SnakeScore[];
	/** A Member's best score at Snake on every day they've played. */
	snakeScoresBy(member: string): SnakeScore[];
	/** Keeps a score if it's the Member's best that day. */
	recordScore(score: SnakeScore): void;
	close(): void;
}

/**
 * The goes in the Hub's database: the open one, or a new one at `path`, created and upgraded as needed. `:memory:`
 * keeps it in memory. Closing only closes a database it opened itself.
 */
export function openGameStore(at: string | DatabaseSync): GameStore {
	const owned = typeof at === 'string';
	const db = owned ? openHubDatabase(at) : at;

	const select = db.prepare('SELECT day, member, word, at FROM word_goes WHERE day = ? ORDER BY id');
	const selectBy = db.prepare('SELECT day, member, word, at FROM word_goes WHERE member = ? ORDER BY id');
	const insert = db.prepare('INSERT INTO word_goes (day, member, word, at) VALUES (?, ?, ?, ?)');
	const steps = db.prepare('SELECT day, member, a, op, b, at FROM number_steps WHERE day = ? ORDER BY id');
	const insertStep = db.prepare('INSERT INTO number_steps (day, member, a, op, b, at) VALUES (?, ?, ?, ?, ?, ?)');
	const undoStep = db.prepare(
		'DELETE FROM number_steps WHERE id = (SELECT MAX(id) FROM number_steps WHERE day = ? AND member = ?)'
	);
	const clearSteps = db.prepare('DELETE FROM number_steps WHERE day = ? AND member = ?');
	const results = db.prepare('SELECT day, member, value, at FROM number_results WHERE day = ?');
	const resultsBy = db.prepare('SELECT day, member, value, at FROM number_results WHERE member = ? ORDER BY day');
	const insertResult = db.prepare('INSERT INTO number_results (day, member, value, at) VALUES (?, ?, ?, ?)');
	const tries = db.prepare('SELECT day, member, time, at FROM clock_tries WHERE day = ? ORDER BY id');
	const triesBy = db.prepare('SELECT day, member, time, at FROM clock_tries WHERE member = ? ORDER BY id');
	const insertTry = db.prepare('INSERT INTO clock_tries (day, member, time, at) VALUES (?, ?, ?, ?)');
	const scores = db.prepare('SELECT day, member, score, at FROM snake_scores WHERE day = ?');
	const scoresBy = db.prepare('SELECT day, member, score, at FROM snake_scores WHERE member = ? ORDER BY day');
	const insertScore = db.prepare(
		`INSERT INTO snake_scores (day, member, score, at) VALUES (?, ?, ?, ?)
		ON CONFLICT (day, member) DO UPDATE SET score = excluded.score, at = excluded.at
		WHERE excluded.score > snake_scores.score`
	);
	return {
		goes(day) {
			return select.all(day) as unknown as WordGo[];
		},
		goesBy(member) {
			return selectBy.all(member) as unknown as WordGo[];
		},
		record(go) {
			insert.run(go.day, go.member, go.word, go.at);
		},
		numberSteps(day) {
			return steps.all(day) as unknown as NumberStepRow[];
		},
		recordStep(step) {
			insertStep.run(step.day, step.member, step.a, step.op, step.b, step.at);
		},
		undoStep(day, member) {
			undoStep.run(day, member);
		},
		clearSteps(day, member) {
			clearSteps.run(day, member);
		},
		numberResults(day) {
			return results.all(day) as unknown as NumberResultRow[];
		},
		numberResultsBy(member) {
			return resultsBy.all(member) as unknown as NumberResultRow[];
		},
		recordResult(result) {
			insertResult.run(result.day, result.member, result.value, result.at);
		},
		clockTries(day) {
			return tries.all(day) as unknown as ClockTry[];
		},
		clockTriesBy(member) {
			return triesBy.all(member) as unknown as ClockTry[];
		},
		recordTry(made) {
			insertTry.run(made.day, made.member, made.time, made.at);
		},
		snakeScores(day) {
			return scores.all(day) as unknown as SnakeScore[];
		},
		snakeScoresBy(member) {
			return scoresBy.all(member) as unknown as SnakeScore[];
		},
		recordScore({ day, member, score, at }) {
			insertScore.run(day, member, score, at);
		},
		close() {
			if (owned) db.close();
		}
	};
}
