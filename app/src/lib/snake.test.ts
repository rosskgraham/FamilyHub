import { describe, expect, it } from 'vitest';
import { unbroken } from './snake-scene.ts';
import {
	advance,
	carryOn,
	COLS,
	hold,
	newGame,
	ROWS,
	speedOf,
	swiped,
	turn,
	verdict,
	type Direction,
	type SnakeGame,
	type Square
} from './snake.ts';

const HALF = () => 0.5;

/** A game past its countdown, with the fruit out of the way in a corner. */
function running(over: Partial<SnakeGame> = {}): SnakeGame {
	return { ...newGame(HALF), phase: 'run', fruit: [0, 0], ...over };
}

/** On by so many squares. */
function go(game: SnakeGame, squares = 1) {
	for (let i = 0; i < squares; i++) advance(game, 1 / speedOf(game.score) + 1e-9, HALF);
}

/** A snake of so many squares, its head at a square and the rest behind it. */
function lying(head: Square, direction: Direction, length: number): Partial<SnakeGame> {
	const [x, y] = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[direction] as Square;
	const body = Array.from({ length }, (_, i): Square => [
		(head[0] + x * i + COLS) % COLS,
		(head[1] + y * i + ROWS) % ROWS
	]);
	return { body, direction, leaving: null };
}

describe('turning', () => {
	it('happens at the next square, with up to two turns waiting', () => {
		const game = running({ along: 0.5 });
		turn(game, 'down');
		turn(game, 'left');
		turn(game, 'up');
		expect(game.turns).toEqual(['down', 'left']);
		go(game);
		expect(game.body[0]).toEqual([6, 6]);
		go(game);
		expect(game.body[0]).toEqual([5, 6]);
		expect(game.turns).toEqual([]);
	});

	it('is never straight back, nor the way it’s already going, counting a turn that’s waiting', () => {
		for (const [direction, back] of [
			['right', 'left'],
			['left', 'right'],
			['up', 'down'],
			['down', 'up']
		] as [Direction, Direction][]) {
			const game = running(lying([15, 5], direction, 4));
			turn(game, back);
			turn(game, direction);
			expect(game.turns).toEqual([]);
		}
		const game = running();
		turn(game, 'down');
		turn(game, 'up');
		expect(game.turns).toEqual(['down']);
	});

	describe('soon after a square', () => {
		/** So little time that the snake has hardly moved. */
		const NOW = 1e-6;
		const straight = (along: number, over: Partial<SnakeGame> = {}) => running({ along, ...over });

		it('is made from the square just left, with the rest of the snake where it was', () => {
			const game = straight(0.34);
			turn(game, 'down');
			advance(game, NOW, HALF);
			expect(game.body).toEqual([
				[5, 6],
				[5, 5],
				[4, 5],
				[3, 5]
			]);
			expect(game).toMatchObject({ direction: 'down', turns: [], leaving: [2, 5], phase: 'run' });
			expect(game.along).toBeCloseTo(0.34);
		});

		it('waits for the next square any later than that', () => {
			const game = straight(0.36);
			turn(game, 'down');
			advance(game, NOW, HALF);
			expect(game.body[0]).toEqual([6, 5]);
			go(game);
			expect(game.body[0]).toEqual([6, 6]);
		});

		it('waits if it turned there already, so a turn is never undone nor doubled straight back', () => {
			for (const [second, to] of [
				['right', [6, 6]],
				['left', [4, 6]]
			] as [Direction, Square][]) {
				const game = straight(0.1);
				turn(game, 'down');
				advance(game, NOW, HALF);
				turn(game, second);
				advance(game, NOW, HALF);
				expect(game.body[0]).toEqual([5, 6]);
				go(game);
				expect(game.body[0]).toEqual(to);
			}
			// The same when the first turn was made at the square, not after it.
			const game = straight(0.5);
			turn(game, 'down');
			go(game);
			game.along = 0.1;
			turn(game, 'left');
			advance(game, NOW, HALF);
			expect(game.body[0]).toEqual([6, 6]);
		});

		it('waits if it has just eaten, so the fruit still counts once', () => {
			const game = straight(0, { fruit: [7, 5] });
			go(game);
			expect(game.score).toBe(1);
			turn(game, 'down');
			advance(game, NOW, HALF);
			expect(game.body[0]).toEqual([7, 5]);
			go(game);
			expect(game.body[0]).toEqual([7, 6]);
			expect(game.score).toBe(1);
		});

		it('waits if it would run into itself there', () => {
			const body: Square[] = [
				[6, 5],
				[5, 5],
				[4, 5],
				[4, 6],
				[5, 6],
				[5, 7]
			];
			const game = straight(0.1, { body, leaving: [5, 8] });
			turn(game, 'down');
			advance(game, NOW, HALF);
			expect(game.phase).toBe('run');
			expect(game.body).toEqual(body);
			go(game);
			expect(game.body[0]).toEqual([6, 6]);
		});

		it('eats fruit beside that square, and goes round an edge', () => {
			const fed = straight(0.1, { fruit: [5, 6] });
			turn(fed, 'down');
			advance(fed, NOW, HALF);
			expect(fed.score).toBe(1);
			expect(fed.body).toEqual([
				[5, 6],
				[5, 5],
				[4, 5],
				[3, 5],
				[2, 5]
			]);
			const edge = straight(0.1, { ...lying([6, 10], 'right', 4), leaving: [2, 10] });
			turn(edge, 'down');
			advance(edge, NOW, HALF);
			expect(edge.body[0]).toEqual([5, 0]);
		});
	});

	it('takes a swipe of 34 or more, the way it goes the most', () => {
		expect(swiped(33, -33)).toBeNull();
		expect(swiped(34, 20)).toBe('right');
		expect(swiped(-34, 20)).toBe('left');
		expect(swiped(20, 34)).toBe('down');
		expect(swiped(20, -40)).toBe('up');
	});
});

describe('the edges', () => {
	it.each([
		['right', [29, 5], [0, 5]],
		['left', [0, 5], [29, 5]],
		['up', [15, 0], [15, 10]],
		['down', [15, 10], [15, 0]]
	] as [Direction, Square, Square][])('bring it back whole on the opposite side, going %s', (direction, from, to) => {
		const game = running({ ...lying(from, direction, 4), fruit: [3, 3] });
		const before = [...game.body];
		go(game);
		expect(game.body).toEqual([to, ...before.slice(0, 3)]);
		go(game, 3);
		expect(game.body).toHaveLength(4);
		expect(game.phase).toBe('run');
		expect(game.body).toEqual(lying(game.body[0]!, direction, 4).body);
	});

	it('leave the snake drawn as one unbroken line, on the board and one board over', () => {
		const across = unbroken([
			[1, 5],
			[0, 5],
			[29, 5],
			[29, 4]
		]);
		expect(across).toEqual({
			path: [
				[1, 5],
				[0, 5],
				[-1, 5],
				[-1, 4]
			],
			across: [-1, 0],
			down: [0]
		});
		const down = unbroken([
			[7, 10],
			[7, 0]
		]);
		expect(down.path).toEqual([
			[7, 10],
			[7, 11]
		]);
		expect(down.down).toEqual([0, 1]);
	});
});

describe('fruit', () => {
	it('makes it one square longer and adds 1 to the score', () => {
		const game = running({ fruit: [7, 5] });
		const { kind } = game;
		go(game);
		expect(game.score).toBe(1);
		expect(game.body).toEqual([
			[7, 5],
			[6, 5],
			[5, 5],
			[4, 5],
			[3, 5]
		]);
		expect(game.kind).not.toBe(kind);
		go(game);
		expect(game.body).toHaveLength(5);
	});

	it('speeds it up from 4.5 squares a second by 0.18, to 11 at most', () => {
		expect(speedOf(0)).toBe(4.5);
		expect(speedOf(1)).toBeCloseTo(4.68);
		expect(speedOf(36)).toBeCloseTo(10.98);
		expect(speedOf(37)).toBe(11);
		// The squares it covers in a second.
		const squares = (score: number) => {
			const game = running({ score, body: [[2, 5]] });
			for (let i = 0; i < 10; i++) advance(game, 0.1, HALF);
			return game.body[0]![0] - 2 + game.along;
		};
		expect(squares(0)).toBeCloseTo(4.5);
		expect(squares(10)).toBeCloseTo(6.3);
	});

	it('never appears under the snake, wherever the random number falls', () => {
		for (let i = 0; i < 1000; i++) {
			const game = running({ ...lying([20, 5], 'right', 21), fruit: [21, 5] });
			advance(game, 1 / speedOf(0) + 1e-9, () => i / 1000);
			expect(game.score).toBe(1);
			expect(game.body).not.toContainEqual(game.fruit);
		}
	});

	it('has nowhere to go once the snake fills the board', () => {
		const squares: Square[] = [];
		for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) squares.push([y % 2 ? COLS - 1 - x : x, y]);
		// All but the first square, with the head beside it.
		const game = running({ body: squares.slice(1), direction: 'left', fruit: [0, 0], leaving: null });
		go(game);
		expect(game.body).toHaveLength(COLS * ROWS);
		expect(game.fruit).toBeNull();
	});
});

describe('running into itself', () => {
	/** Round in a ring of four squares: down, left and up. */
	function ring(length: number) {
		const game = running(lying([10, 5], 'right', length));
		for (const way of ['down', 'left', 'up'] as const) {
			turn(game, way);
			go(game);
		}
		return game;
	}

	it('ends the game, and nothing moves after', () => {
		const game = ring(5);
		expect(game.phase).toBe('over');
		const body = structuredClone(game.body);
		go(game, 3);
		expect(game.body).toEqual(body);
	});

	it('doesn’t happen in the square its tail is leaving', () => {
		const game = ring(4);
		expect(game.phase).toBe('run');
		expect(game.body[0]).toEqual([9, 5]);
	});
});

it('counts down 3, 2, 1 at the start and after a pause, and carries on from the same place', () => {
	const game = newGame(HALF);
	const counts = new Set<number>();
	const countDown = () => {
		counts.clear();
		while (game.phase === 'count') {
			counts.add(Math.ceil(game.count));
			advance(game, 1 / 60, HALF);
		}
		expect([...counts]).toEqual([3, 2, 1]);
	};
	countDown();
	advance(game, 0.3, HALF);
	const { body, along } = structuredClone(game);
	hold(game);
	advance(game, 5, HALF);
	carryOn(game);
	countDown();
	expect(game).toMatchObject({ phase: 'run', body, along });
});

it('says how the game went against today’s bests', () => {
	const bests = { leo: 14, maya: 9 };
	expect(verdict(15, 'maya', bests)).toBe('The best score today!');
	expect(verdict(14, 'maya', bests)).toBe('Level with the best score today!');
	expect(verdict(10, 'maya', bests)).toBe('Your best today.');
	expect(verdict(9, 'maya', bests)).toBe('Your best today is 9.');
	expect(verdict(1, 'sam', {})).toBe('The best score today!');
	expect(verdict(0, 'sam', {})).toBe('You ran into yourself.');
	expect(verdict(20, null, bests)).toBe('You ran into yourself.');
});
