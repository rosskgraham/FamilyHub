// Draws Family Wars (AB#198) on its canvas, as the prototype does (design/mockups/games/family-wars.html). The game
// itself is in family-wars.ts.
import {
	aimDots,
	arrowAt,
	clamp,
	foodOf,
	hand,
	HEIGHT,
	MAX_PULL,
	pose,
	settled,
	throwOf,
	WIDTH,
	type Fighter,
	type Food,
	type Game,
	type Pie,
	type Point,
	type Pull,
	type Side
} from './family-wars.ts';

export interface Look {
	/** The Evening theme. */
	dark: boolean;
	/** Each player's own colour, as the canvas takes it, not a CSS variable. */
	colours: [string, string];
	reducedMotion: boolean;
}

type Canvas = CanvasRenderingContext2D;

function oval(c: Canvas, x: number, y: number, rx: number, ry: number, fill: string) {
	c.fillStyle = fill;
	c.beginPath();
	c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
	c.fill();
}

function line(c: Canvas, colour: string, width: number, ...points: [number, number][]) {
	c.strokeStyle = colour;
	c.lineWidth = width;
	c.beginPath();
	for (const [x, y] of points) c.lineTo(x, y);
	c.stroke();
}

function fade(c: Canvas, from: number, to: number, stops: [number, string][]) {
	const gradient = c.createLinearGradient(0, from, 0, to);
	for (const [at, colour] of stops) gradient.addColorStop(at, colour);
	return gradient;
}

function drawSky(c: Canvas, dark: boolean) {
	c.fillStyle = fade(
		c,
		0,
		HEIGHT,
		dark
			? [
					[0, '#1b1a44'],
					[0.7, '#4a2f6b']
				]
			: [
					[0, '#8fd6e8'],
					[0.75, '#ffe3b8']
				]
	);
	c.fillRect(0, 0, WIDTH, HEIGHT);
	oval(c, 1500, 170, 64, 64, dark ? '#fff1c9' : '#ffcf4a');
}

function drawClouds(c: Canvas, dark: boolean, drift: number) {
	const cloud = dark ? '#6b5190' : '#ffd3e4';
	for (const [x, y, size] of [
		[330, 210, 1],
		[880, 150, 1.25],
		[1300, 260, 0.8]
	] as const) {
		const at = (((x + drift) % WIDTH) + WIDTH) % WIDTH;
		oval(c, at, y, 70 * size, 40 * size, cloud);
		oval(c, at - 55 * size, y + 16 * size, 48 * size, 28 * size, cloud);
		oval(c, at + 58 * size, y + 14 * size, 52 * size, 30 * size, cloud);
	}
}

function drawHills(c: Canvas, dark: boolean) {
	const [far, near] = dark ? ['#5a2f63', '#6a3868'] : ['#f7b2a6', '#f9c1a9'];
	oval(c, 260, 640, 300, 210, far);
	oval(c, 980, 660, 420, 250, near);
	oval(c, 1620, 640, 320, 220, far);
}

function drawCake(c: Canvas, dark: boolean, ground: number[]) {
	const sponge = new Path2D();
	sponge.moveTo(0, HEIGHT);
	for (let x = 0; x <= WIDTH; x += 4) sponge.lineTo(x, ground[x]!);
	sponge.lineTo(WIDTH, HEIGHT);
	sponge.closePath();
	c.fillStyle = fade(c, 380, HEIGHT, [
		[0, dark ? '#b9803f' : '#efbd73'],
		[1, dark ? '#80511f' : '#cf8f43']
	]);
	c.fill(sponge);

	// A layer of jam, and crumbs, inside the cake.
	c.save();
	c.clip(sponge);
	const jam: [number, number][] = [];
	for (let x = 0; x <= WIDTH; x += 16) jam.push([x, 702 + 4 * Math.sin(x / 90)]);
	line(c, dark ? '#a52a45' : '#d8405c', 20, ...jam);
	c.fillStyle = dark ? '#fff3' : '#a7682a55';
	for (let i = 0; i < 120; i++) c.fillRect((i * 139) % WIDTH, 640 + ((i * 53) % 120), 7, 5);
	c.restore();

	// Icing, with sprinkles.
	c.fillStyle = dark ? '#d987ae' : '#ff9dc4';
	c.beginPath();
	for (let x = 0; x <= WIDTH; x += 4) c.lineTo(x, ground[x]!);
	for (let x = WIDTH; x >= 0; x -= 4) c.lineTo(x, ground[x]! + 20 + 11 * Math.sin(x / 19) + 6 * Math.sin(x / 47));
	c.fill();
	for (let x = 20; x < WIDTH; x += 37) {
		c.save();
		c.translate(x, ground[x]! + 11);
		c.rotate(x * 1.7);
		c.fillStyle = ['#fff', '#ffd23f', '#3bb7c4', '#d8405c'][x % 4]!;
		c.fillRect(-8, -3, 16, 6);
		c.restore();
	}
}

/**
 * The scenery, kept as two pictures so it needn't be drawn again each time: the sky, and the hills and cake in front of
 * the clouds. Each is drawn again only when it changes: the theme, a new game's cake, or a bite.
 */
export function newScenery(blank: () => Canvas) {
	const sky = blank();
	const front = blank();
	let shown: { dark: boolean; ground: number[] | null } | null = null;
	return (dark: boolean, ground: number[] | null) => {
		if (shown?.dark !== dark) drawSky(sky, dark);
		if (shown?.dark !== dark || shown.ground !== ground) {
			front.clearRect(0, 0, WIDTH, HEIGHT);
			drawHills(front, dark);
			if (ground) drawCake(front, dark, ground);
		}
		shown = { dark, ground };
		return { sky: sky.canvas, front: front.canvas };
	};
}
export type Scenery = ReturnType<typeof newScenery>;

/** How often to draw: on every refresh of the screen, at most SLOW_RATE times a second, or not until something changes. */
export type Pace = 'full' | 'slow' | 'still';
const SLOW_RATE = 30;

/** Full speed only for what looks jerky without it: a pull, a pie, its splat, or a player hopping, jumping or dropping. */
export function paceOf(game: Game | null, pull: Pull | null, paused: boolean): Pace {
	if (!game || paused || settled(game)) return 'still';
	const moving = game.fighters.some((f) => f.hop > 0 || f.y !== game.ground[Math.round(f.x)]);
	return pull || game.pie || game.bits.length || moving || game.phase === 'over' ? 'full' : 'slow';
}

/** Says at each refresh, given its time in milliseconds, whether to draw. */
export function newPacer() {
	const gap = 1000 / SLOW_RATE;
	let due = 0;
	return (pace: Pace, now: number): boolean => {
		// A refresh can come a little early, and waiting for the one after would make it slower than it should be.
		if (pace === 'slow' && now < due - 1) return false;
		due = pace === 'slow' && now - due < gap ? due + gap : now + gap;
		return true;
	};
}

const DARK_LINE = '#3a2a35';

/** A player, from their feet. `aiming` is the way they're pulling back, or true while it's their turn. */
function drawFighter(
	c: Canvas,
	f: Fighter,
	colour: string,
	time: number,
	aiming: number | boolean,
	won: boolean,
	still: boolean
) {
	const { up, bob, blink } = pose(f, time, won, still);
	const { dir } = f;
	const out = f.hearts <= 0;
	oval(c, f.x, f.y + 3, 46, 9, '#0003');
	c.save();
	c.translate(f.x, f.y - up);
	if (out) c.rotate(dir * -0.35);
	c.lineCap = 'round';

	for (const x of [-18, 18]) {
		line(c, DARK_LINE, 15, [x, -24], [x, -6]);
		oval(c, x + dir * 5, -5, 14, 8, DARK_LINE);
	}

	line(c, colour, 17, [-dir * 34, -54], [-dir * 56, -36]);
	const holding: [number, number] =
		typeof aiming === 'number'
			? [dir * 34 + Math.cos(aiming) * 30, -104 + Math.sin(aiming) * 12]
			: [dir * (won ? 48 : 46), won ? -104 : aiming ? -112 : -40];
	line(c, colour, 17, [dir * 30, -62], holding);

	c.fillStyle = colour;
	c.beginPath();
	c.roundRect(-45, -112 - bob, 90, 94 + bob, 42);
	c.fill();
	c.save();
	c.clip();
	oval(c, -dir * 38, -50, 34, 80, '#0002');
	c.restore();

	const face = dir * 7;
	oval(c, face, -80 - bob, 34, 27, '#ffe1c4');
	for (const side of [-12, 12]) {
		const eye = face + side;
		if (out) {
			line(c, DARK_LINE, 4, [eye - 5, -90], [eye + 5, -80]);
			line(c, DARK_LINE, 4, [eye + 5, -90], [eye - 5, -80]);
		} else {
			oval(c, eye, -85 - bob, 8, blink ? 1.5 : 10, '#fff');
			if (!blink) oval(c, eye + dir * 3, -84 - bob, 4.5, 5.5, '#2a1a22');
		}
	}
	c.lineWidth = 4;
	c.strokeStyle = '#7c2f2f';
	c.beginPath();
	if (f.hop > 0 || out) c.ellipse(face, -66 - bob, 7, 6, 0, 0, Math.PI * 2);
	else c.arc(face, -72 - bob, 10, 0.3, 2.85);
	c.stroke();

	for (const { x, y, r, colours } of f.splats) {
		oval(c, x, -74 + y, r, r * 0.72, colours[0]);
		oval(c, x + r * 0.7, -68 + y, r * 0.4, r * 0.5, colours[0]);
		oval(c, x - 3, -76 + y, r * 0.35, r * 0.25, colours[1]);
	}
	c.restore();
}

/** Each food, around its middle. */
const DRAW_FOOD: Record<Food['id'], (c: Canvas) => void> = {
	pie(c) {
		c.fillStyle = '#b9793a';
		c.beginPath();
		c.moveTo(-26, 0);
		c.lineTo(26, 0);
		c.lineTo(18, 14);
		c.lineTo(-18, 14);
		c.fill();
		oval(c, 0, -1, 27, 8, '#d99a50');
		oval(c, -10, -7, 12, 9, '#fff6d6');
		oval(c, 8, -8, 13, 10, '#fff6d6');
		oval(c, 0, -15, 9, 8, '#fff');
		oval(c, 1, -23, 5, 5, '#d8263d');
	},
	sprout(c) {
		oval(c, 0, 0, 19, 19, '#5b9a2e');
		oval(c, -5, -5, 12, 12, '#8cc152');
		c.lineWidth = 2.5;
		c.strokeStyle = '#d5ebae';
		c.beginPath();
		c.moveTo(-2, 17);
		c.quadraticCurveTo(-9, 2, 1, -17);
		c.moveTo(-4, 6);
		c.lineTo(-15, -3);
		c.moveTo(-3, 1);
		c.lineTo(10, -8);
		c.stroke();
		oval(c, 0, 18, 6, 4, '#d5ebae');
	},
	jelly(c) {
		oval(c, 0, 13, 27, 6, '#fff');
		c.fillStyle = '#e5355f';
		c.beginPath();
		c.moveTo(-23, 13);
		c.lineTo(-16, -14);
		c.quadraticCurveTo(-8, -24, 0, -15);
		c.quadraticCurveTo(8, -24, 16, -14);
		c.lineTo(23, 13);
		c.fill();
		c.lineCap = 'round';
		line(c, '#ff9db3', 5, [-11, -9], [-15, 6]);
	},
	melon(c) {
		oval(c, 0, 0, 32, 24, '#2f8f46');
		c.lineWidth = 4;
		c.strokeStyle = '#1c5f2d';
		for (const x of [-18, 0, 18]) {
			const from = x < 0 ? Math.PI / 2 : -Math.PI / 2;
			c.beginPath();
			c.ellipse(0, 0, Math.abs(x) || 0.1, 23, 0, from, from + Math.PI);
			c.stroke();
		}
		oval(c, -12, -11, 8, 4, '#7fce8c');
	},
	pizza(c) {
		oval(c, 0, 0, 34, 13, '#c98a3f');
		oval(c, 0, -2, 30, 10, '#c9382b');
		oval(c, 0, -3, 27, 8.5, '#f6c453');
		for (const [x, y] of [
			[-15, -3],
			[-3, -7],
			[4, 0],
			[16, -4]
		] as const)
			oval(c, x, y, 5, 2.6, '#b8322a');
	}
};

function drawFood(c: Canvas, food: Food, { x, y }: Point, spin: number) {
	c.save();
	c.translate(x, y);
	c.rotate(spin);
	DRAW_FOOD[food.id](c);
	c.restore();
}

/** The size of a food's picture for its button, drawn at twice the size it's shown. */
export const PICTURE = { width: 160, height: 112 };

export function drawPicture(c: Canvas, food: Food) {
	c.save();
	c.clearRect(0, 0, PICTURE.width, PICTURE.height);
	c.scale(1.7, 1.7);
	drawFood(c, food, { x: 47, y: 36 }, 0);
	c.restore();
}

/** The food in the hand of whoever's turn it is, and, while they pull, the dots, the power and the pull itself. */
function drawAim(c: Canvas, game: Game, pull: Pull | null, colour: string, dark: boolean) {
	const fighter = game.fighters[game.turn];
	const pie = hand(fighter);
	if (pull) {
		const { from, to } = pull;
		const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
		const back = Math.min(length, MAX_PULL) * 0.16;
		pie.x += ((to.x - from.x) / length) * back;
		pie.y += ((to.y - from.y) / length) * back;

		aimDots(game, pull).forEach((dot, i) => {
			const r = 9 - ((i + 1) * 6) / 9;
			oval(c, dot.x, dot.y, r, r, dark ? '#fff' : '#3a1d12');
		});
		c.lineCap = 'round';
		const thrown = throwOf(pull, foodOf(game));
		if (thrown) {
			const [left, y] = [fighter.x - 60, fighter.y + 42];
			line(c, dark ? '#fff4' : '#0002', 16, [left, y], [left + 120, y]);
			line(c, colour, 16, [left, y], [left + 120 * thrown.power, y]);
		}
		c.setLineDash([4, 14]);
		line(c, dark ? '#fffa' : '#3a1d1299', 5, [from.x, from.y], [to.x, to.y]);
		c.setLineDash([]);
		oval(c, to.x, to.y, 22, 22, colour);
	}
	drawFood(c, foodOf(game), pie, 0);
}

function drawFlying(c: Canvas, food: Food, pie: Pie, dark: boolean) {
	const arrow = arrowAt(pie);
	if (arrow !== null) {
		c.fillStyle = dark ? '#fff' : '#3a1d12';
		c.beginPath();
		c.moveTo(arrow, 124);
		c.lineTo(arrow - 18, 150);
		c.lineTo(arrow + 18, 150);
		c.fill();
	}
	drawFood(c, food, pie, pie.spin);
}

/** Draws the game as it is now, or only the sky behind the choice of players. */
export function draw(
	c: Canvas,
	scenery: Scenery,
	game: Game | null,
	pull: Pull | null,
	{ dark, colours, reducedMotion }: Look
) {
	const { sky, front } = scenery(dark, game?.ground ?? null);
	c.drawImage(sky, 0, 0);
	drawClouds(c, dark, game?.drift ?? 0);
	c.drawImage(front, 0, 0);
	if (!game) return;
	const still = reducedMotion || settled(game);
	const angle = pull && Math.atan2(pull.to.y - pull.from.y, pull.to.x - pull.from.x);
	for (const side of [0, 1] as Side[]) {
		const fighter = game.fighters[side];
		const aiming = game.phase === 'aim' && game.turn === side && (angle ?? true);
		const won = game.phase === 'over' && fighter.hearts > 0;
		drawFighter(c, fighter, colours[side], game.time, aiming, won, still);
	}
	if (game.phase === 'aim') drawAim(c, game, pull, colours[game.turn], dark);
	if (game.pie) drawFlying(c, foodOf(game), game.pie, dark);
	for (const bit of game.bits) {
		c.globalAlpha = clamp(bit.left * 2, 0, 1);
		oval(c, bit.x, bit.y, bit.r, bit.r * 0.8, bit.colour);
	}
	c.globalAlpha = 1;
}
