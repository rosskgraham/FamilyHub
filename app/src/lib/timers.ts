// Kitchen timers (AB#151): started at the wall, kept by the Hub's server, and shown counting down in the header.
// Everything here is shared by the page and the server; the server's store is in server/timers.ts.

export interface Timer {
	id: number;
	/** The length it was started with, plus any minutes added. */
	minutes: number;
	name: string | null;
	/** When it finishes, an ISO time. The page works out what's left from this and its own clock. */
	endsAt: string;
}

export const MAX_TIMERS = 4;
export const MAX_MINUTES = 180;
export const MAX_NAME = 20;
export const PRESETS = [1, 2, 3, 5, 10, 15, 20, 30];
export const NAME_CHIPS = ['Pasta', 'Eggs', 'Oven'];

export function isMinutes(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MINUTES;
}

/** One step up or down in the custom length: a minute at a time to 10, then 5, between 1 and 180. */
export function stepMinutes(minutes: number, direction: 1 | -1): number {
	let next: number;
	if (direction === 1) next = minutes < 10 ? minutes + 1 : (Math.floor(minutes / 5) + 1) * 5;
	else next = minutes <= 10 ? minutes - 1 : (Math.ceil(minutes / 5) - 1) * 5;
	return Math.min(MAX_MINUTES, Math.max(1, next));
}

/** A name trimmed, or null for none; also null if it's over 20 characters. */
export function cleanName(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	return name && name.length <= MAX_NAME ? name : null;
}

/** What a timer is called: its name, or "10 min timer". */
export function timerLabel(timer: Pick<Timer, 'name' | 'minutes'>): string {
	return timer.name ?? `${timer.minutes} min timer`;
}

/** Seconds left, rounded up, never below 0. */
export function timeLeft(timer: Pick<Timer, 'endsAt'>, now: Date): number {
	return Math.max(0, Math.ceil((new Date(timer.endsAt).getTime() - now.getTime()) / 1000));
}

/** m:ss, or h:mm:ss from an hour. */
export function formatLeft(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = seconds % 60;
	const ss = String(s).padStart(2, '0');
	return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Soonest first. */
export function soonestFirst(timers: Timer[]): Timer[] {
	return [...timers].sort((a, b) => a.endsAt.localeCompare(b.endsAt) || a.id - b.id);
}

export interface HeaderTimer {
	left: string;
	done: boolean;
	name: string;
	more: number;
}

/** What the header shows: the soonest timer, and how many others there are. Null when none are running. */
export function headerTimer(timers: Timer[], now: Date): HeaderTimer | null {
	const [first] = soonestFirst(timers);
	if (!first) return null;
	const seconds = timeLeft(first, now);
	return {
		left: seconds === 0 ? 'Done' : formatLeft(seconds),
		done: seconds === 0,
		name: timerLabel(first),
		more: timers.length - 1
	};
}
