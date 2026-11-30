import { isPracticeDay } from '#lib/guest-game.ts';
import { applyStep, OPERATORS, type NumberGame, type Operator, type Refusal, type Step } from '#lib/number-game.ts';
import type { DayKey } from '#lib/time.ts';
import { gameState, isFinished, MAX_GOES, score, WORD_LENGTH, type GameState, type Go } from '#lib/word-game.ts';
import { drawFor, solutionFor } from './numbers.ts';
import type { NumberMove } from './number-play.ts';
import { wordFor } from './today.ts';
import { answers, isAllowedGuess } from './words.ts';

// A guest's practice game (AB#114): a puzzle from an earlier day, checked here and kept nowhere. Nothing in this file
// can reach the Hub's database; the page holds the guest's goes or steps and sends them with each move, and only a
// practice day, never today or later, can be asked for, so today's word and way stay secret.

export type GuestWordResult =
	| { ok: true; go: Go; state: GameState; end?: { answer: string } }
	| { ok: false; problem: 'bad day' | 'bad goes' | 'finished' | 'too short' | 'not a word' };

/** A guest's go at a practice word, after the goes `before` it. The word is sent only once the game is over. */
export function guestGo(day: unknown, today: DayKey, before: unknown, guess: string): GuestWordResult {
	if (!isPracticeDay(day, today)) return { ok: false, problem: 'bad day' };
	if (!Array.isArray(before) || before.length >= MAX_GOES) return { ok: false, problem: 'bad goes' };
	const answer = wordFor(day, answers);
	const goes: Go[] = [];
	for (const earlier of before) {
		if (typeof earlier !== 'string' || !isAllowedGuess(earlier)) return { ok: false, problem: 'bad goes' };
		const word = earlier.toLowerCase();
		goes.push({ word, marks: score(answer, word) });
	}
	if (isFinished(gameState(goes))) return { ok: false, problem: 'finished' };

	const word = guess.trim().toLowerCase();
	if (!new RegExp(`^[a-z]{${WORD_LENGTH}}$`).test(word)) return { ok: false, problem: 'too short' };
	if (!isAllowedGuess(word)) return { ok: false, problem: 'not a word' };
	const go = { word, marks: score(answer, word) };
	const state = gameState([...goes, go]);
	return isFinished(state) ? { ok: true, go, state, end: { answer } } : { ok: true, go, state };
}

/** How a guest's Number of the day ended: the number finished on, and one way to the target. */
export interface GuestNumberEnd {
	value: number;
	solution: Step[];
}

export type GuestNumberResult =
	| { ok: true; game: NumberGame; end?: GuestNumberEnd }
	| { ok: false; problem: Refusal | 'bad day' | 'bad steps' | 'finished' | 'not left' };

const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/** The numbers left after steps, or null if one of them isn't allowed. */
function replay(drawn: number[], before: unknown[]): { numbers: number[]; steps: Step[] } | null {
	let numbers = drawn;
	const steps: Step[] = [];
	for (const raw of before) {
		const { a, op, b } = (raw ?? {}) as Record<string, unknown>;
		if (!whole(a) || !whole(b) || !OPERATORS.includes(op as Operator)) return null;
		const next = applyStep(numbers, a, op as Operator, b);
		if (typeof next === 'string') return null;
		numbers = next;
		steps.push({ a, op: op as Operator, b, answer: next.at(-1)! });
	}
	return { numbers, steps };
}

/** A guest's move in a practice game of Number of the day, after the steps already made. */
export function guestNumberMove(day: unknown, today: DayKey, before: unknown, move: NumberMove): GuestNumberResult {
	if (!isPracticeDay(day, today)) return { ok: false, problem: 'bad day' };
	if (!Array.isArray(before)) return { ok: false, problem: 'bad steps' };
	const { numbers: drawn, target } = drawFor(day);
	const played = replay(drawn, before);
	if (!played) return { ok: false, problem: 'bad steps' };
	let { numbers, steps } = played;
	// A game that reached the target is over.
	if (steps.length && numbers.at(-1) === target) return { ok: false, problem: 'finished' };

	let finished: number | undefined;
	switch (move.kind) {
		case 'step': {
			const next = applyStep(numbers, move.a, move.op, move.b);
			if (typeof next === 'string') return { ok: false, problem: next };
			numbers = next;
			steps = [...steps, { a: move.a, op: move.op, b: move.b, answer: next.at(-1)! }];
			if (next.at(-1) === target) finished = target;
			break;
		}
		case 'undo':
			steps = steps.slice(0, -1);
			numbers = replay(drawn, steps)!.numbers;
			break;
		case 'restart':
			steps = [];
			numbers = drawn;
			break;
		case 'finish':
			if (!numbers.includes(move.value)) return { ok: false, problem: 'not left' };
			finished = move.value;
			break;
	}
	if (finished === undefined) {
		return { ok: true, game: { numbers, target, steps, state: steps.length ? 'playing' : 'new', away: null } };
	}
	const away = Math.abs(finished - target);
	const game: NumberGame = { numbers, target, steps, state: away === 0 ? 'got' : 'away', away };
	return { ok: true, game, end: { value: finished, solution: solutionFor(day) } };
}
