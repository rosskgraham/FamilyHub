// Draws Snake (AB#203) on its canvas, as the prototype does (design/mockups/games/snake.html). The game itself is in
// snake.ts.
import { COLS, ROWS, STEPS, type Fruit, type SnakeGame, type Square } from './snake.ts';

/** The prototype's size, which the drawing is in. */
export const WIDTH = 1856;
export const HEIGHT = 764;
/** A square's side, and where the board starts. */
const SIDE = 60;
const LEFT = 28;
const TOP = 92;

type Canvas = CanvasRenderingContext2D;
type Point = [number, number];

function oval(c: Canvas, x: number, y: number, rx: number, ry: number, fill: string, turn = 0) {
	c.fillStyle = fill;
	c.beginPath();
	c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
	c.fill();
}

function line(c: Canvas, colour: string, width: number, ...points: Point[]) {
	c.strokeStyle = colour;
	c.lineWidth = width;
	c.beginPath();
	for (const [x, y] of points) c.lineTo(x, y);
	c.stroke();
}

function drawBoard(c: Canvas, dark: boolean) {
	c.clearRect(0, 0, WIDTH, HEIGHT);
	c.fillStyle = dark ? '#202c55' : '#fff6e6';
	c.fillRect(LEFT, TOP, COLS * SIDE, ROWS * SIDE);
	c.fillStyle = dark ? '#27356394' : '#f9dcc4';
	for (let x = 0; x < COLS; x++) {
		for (let y = x % 2; y < ROWS; y += 2) c.fillRect(LEFT + x * SIDE, TOP + y * SIDE, SIDE, SIDE);
	}
	// An open, dashed edge: the snake can go through it.
	c.lineWidth = 6;
	c.lineCap = 'round';
	c.strokeStyle = dark ? '#8ea0e0' : '#d2503f';
	c.setLineDash([18, 24]);
	c.strokeRect(LEFT - 5, TOP - 5, COLS * SIDE + 10, ROWS * SIDE + 10);
	c.setLineDash([]);
}

/** The board, drawn once on a canvas of its own and kept at the size it's shown, and drawn again only when the theme changes. */
export function newBoard(blank: () => Canvas) {
	const board = blank();
	let shown: boolean | null = null;
	return (dark: boolean) => {
		if (shown !== dark) drawBoard(board, dark);
		shown = dark;
		return board.canvas;
	};
}
export type Board = ReturnType<typeof newBoard>;

const middle = ([x, y]: Square): Point => [LEFT + (x + 0.5) * SIDE, TOP + (y + 0.5) * SIDE];
const between = (a: Point, b: Point, k: number): Point => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

const LEAF = '#2f8f46';

function drawFruit(c: Canvas, kind: Fruit, at: Square, time: number) {
	c.save();
	c.translate(...middle(at));
	const size = 1 + Math.sin(time * 4) * 0.05;
	c.scale(size, size);
	oval(c, 0, 22, 18, 5, '#0002');
	if (kind === 'strawberry') {
		c.fillStyle = '#e0263f';
		c.beginPath();
		c.moveTo(0, 24);
		c.bezierCurveTo(-34, 2, -22, -18, 0, -12);
		c.bezierCurveTo(22, -18, 34, 2, 0, 24);
		c.fill();
		for (const [x, y] of [
			[-9, -2],
			[8, -3],
			[0, 6],
			[-6, 11],
			[7, 10]
		] as Point[])
			oval(c, x, y, 1.8, 2.6, '#ffe08a');
		for (const turn of [-0.9, 0, 0.9]) oval(c, turn * 10, -14, 8, 4, LEAF, turn);
	} else if (kind === 'orange') {
		oval(c, 0, 2, 22, 22, '#f08a1c');
		oval(c, -7, -6, 7, 5, '#ffbd66', -0.6);
		oval(c, 6, -20, 10, 5, LEAF, -0.4);
	} else {
		for (const [x, y] of [
			[-12, -6],
			[0, -8],
			[12, -6],
			[-6, 4],
			[6, 4],
			[0, 14]
		] as Point[]) {
			oval(c, x, y, 9, 9, '#7a3fae');
			oval(c, x - 3, y - 3, 2.6, 2.6, '#c79be8');
		}
		c.lineCap = 'round';
		line(c, LEAF, 5, [0, -15], [5, -24]);
	}
	c.restore();
}

/** One step between two squares next to each other, on or back, even when the edge is between them. */
const near = (step: number, size: number) => (step > 1 ? step - size : step < -1 ? step + size : step);

/**
 * The snake as one unbroken line of squares from its head, running on past the edges it's gone through, and how many
 * boards away it reaches each way. Drawn once for each of those boards, moved back onto the real one, all of it shows.
 */
export function unbroken(squares: Square[]): { path: Square[]; across: number[]; down: number[] } {
	const path: Square[] = [squares[0]!];
	for (let i = 1; i < squares.length; i++) {
		const [x, y] = path[i - 1]!;
		const [a, b] = [squares[i - 1]!, squares[i]!];
		path.push([x + near(b[0] - a[0], COLS), y + near(b[1] - a[1], ROWS)]);
	}
	const boards = (at: number[], size: number) => {
		const [from, to] = [Math.floor(Math.min(...at) / size), Math.floor(Math.max(...at) / size)];
		return Array.from({ length: to - from + 1 }, (_, i) => from + i);
	};
	return {
		path,
		across: boards(
			path.map(([x]) => x),
			COLS
		),
		down: boards(
			path.map(([, y]) => y),
			ROWS
		)
	};
}

function drawSnake(c: Canvas, game: SnakeGame, colour: string, dark: boolean) {
	const { body, leaving, along } = game;
	const over = game.phase === 'over';
	const { path, across, down } = unbroken(leaving ? [...body, leaving] : body);
	const points = path.map(middle);
	const k = over ? 1 : along;
	points[0] = between(points[1]!, points[0]!, k);
	if (leaving) points.push(between(points.pop()!, points.at(-1)!, k));

	c.save();
	c.beginPath();
	c.rect(LEFT, TOP, COLS * SIDE, ROWS * SIDE);
	c.clip();
	for (const x of across) {
		for (const y of down) {
			c.save();
			c.translate(-x * COLS * SIDE, -y * ROWS * SIDE);
			drawWhole(c, game, points, colour, dark);
			c.restore();
		}
	}
	c.restore();
}

function drawWhole(c: Canvas, game: SnakeGame, points: Point[], colour: string, dark: boolean) {
	const over = game.phase === 'over';
	const outline = dark ? '#fff' : '#fff8';
	c.lineCap = c.lineJoin = 'round';
	line(c, '#0002', 44, ...points.map(([x, y]): Point => [x, y + 5]));
	line(c, outline, 44, ...points);
	line(c, colour, 38, ...points);
	c.setLineDash([2, 28]);
	line(c, '#fff6', 14, ...points);
	c.setLineDash([]);

	const [x, y] = STEPS[game.direction];
	c.save();
	c.translate(...points[0]!);
	c.rotate(Math.atan2(y, x));
	const size = 1 + game.bite * 0.18;
	c.scale(size, size);
	// Its tongue, now and then.
	if (!over && game.time % 2 < 0.25) {
		line(c, '#d8263d', 4, [24, 0], [38, 0], [44, -5]);
		line(c, '#d8263d', 4, [38, 0], [44, 5]);
	}
	oval(c, 2, 0, 28, 25, outline);
	oval(c, 2, 0, 26, 23, colour);
	for (const eye of [-11, 11]) {
		if (over) {
			line(c, '#fff', 4, [3, eye - 5], [13, eye + 5]);
			line(c, '#fff', 4, [13, eye - 5], [3, eye + 5]);
		} else {
			oval(c, 8, eye, 8.5, 8.5, '#fff');
			oval(c, 11, eye, 4.5, 4.5, '#1c1420');
		}
	}
	c.restore();
}

/** Draws the game as it is now, or only the board while choosing a player. */
export function draw(c: Canvas, board: Board, game: SnakeGame | null, look: { dark: boolean; colour: string }) {
	c.clearRect(0, 0, WIDTH, HEIGHT);
	// Copied as it is, as shrinking it for every frame is slow.
	c.save();
	c.resetTransform();
	c.drawImage(board(look.dark), 0, 0);
	c.restore();
	if (!game) return;
	if (game.fruit) drawFruit(c, game.kind, game.fruit, game.time);
	drawSnake(c, game, look.colour, look.dark);
}
