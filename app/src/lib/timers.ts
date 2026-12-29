// Kitchen timers (AB#151): started at the wall, kept by the Hub's server, and shown counting down in the header.
// Everything here is shared by the page and the server; the server's store is in server/timers.ts.
import { LIGHT_BEFORE_MS } from './alarms.ts';

export interface Timer {
	id: number;
	/** The length it was started with, plus any minutes added. */
	minutes: number;
	name: string | null;
	/** When it finishes, an ISO time. The page works out what's left from this and its own clock. */
	endsAt: string;
}

export const MAX_TIMERS = 4;
export const MAX_MINUTES = 720;
export const MAX_HOURS = 12;
export const MAX_NAME = 20;
export const PRESETS = [1, 2, 3, 5, 10, 15, 20, 30];
export const NAME_CHIPS = ['Pasta', 'Eggs', 'Oven'];

export function isMinutes(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MINUTES;
}

/** A custom length, set as hours and minutes (AB#211); the store keeps whole minutes. */
export interface Length {
	hours: number;
	minutes: number;
}

/** The whole minutes of a length. */
export const lengthMinutes = ({ hours, minutes }: Length): number => hours * 60 + minutes;

/** Hours go 0 to 12. Going up from 11 h to 12 h drops the minutes, as nothing goes past 12 h. */
export function stepHours(length: Length, direction: 1 | -1): Length {
	const hours = Math.min(MAX_HOURS, Math.max(0, length.hours + direction));
	return { hours, minutes: hours === MAX_HOURS ? 0 : length.minutes };
}

/**
 * Minutes go 0 to 55, never into the hours. With no hours: a minute at a time to 10, then by 5. Once there are hours:
 * by 5 from 0, so 7 goes up to 10 and down to 5. At 12 h they stay at 0.
 */
export function stepMinutes(length: Length, direction: 1 | -1): Length {
	const { hours, minutes } = length;
	if (hours >= MAX_HOURS) return { hours, minutes: 0 };
	const byOne = hours === 0;
	let next: number;
	if (direction === 1) next = byOne && minutes < 10 ? minutes + 1 : (Math.floor(minutes / 5) + 1) * 5;
	else next = byOne && minutes <= 10 ? minutes - 1 : (Math.ceil(minutes / 5) - 1) * 5;
	return { hours, minutes: Math.min(55, Math.max(0, next)) };
}

/** A length as it reads: "45 min", "5 h", "1 h 30 min". */
export function formatLength(minutes: number): string {
	if (minutes < 60) return `${minutes} min`;
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** A name trimmed, or null for none; also null if it's over 20 characters. */
export function cleanName(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	return name && name.length <= MAX_NAME ? name : null;
}

/** What a timer is called: its name, or "10 min timer" ("1 h 30 min timer"). */
export function timerLabel(timer: Pick<Timer, 'name' | 'minutes'>): string {
	return timer.name ?? `${formatLength(timer.minutes)} timer`;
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

// A finished timer rings (AB#152): the whole screen, with the ring sound repeated for 2 minutes, then silently until
// Stop, and clearing itself after 30 minutes.

/** The ring is played again this often while it sounds. */
export const RING_REPEAT_MS = 5000;
/** How long it sounds. */
export const RING_SOUND_MS = 2 * 60_000;
/** How long after finishing a timer clears itself. */
export const RING_CLEAR_MS = 30 * 60_000;

const sinceEnd = (timer: Pick<Timer, 'endsAt'>, now: Date) => now.getTime() - new Date(timer.endsAt).getTime();

/** Finished, and left for 30 minutes. */
export function isCleared(timer: Pick<Timer, 'endsAt'>, now: Date): boolean {
	return sinceEnd(timer, now) >= RING_CLEAR_MS;
}

/** The timers ringing now, the earliest to finish first. */
export function ringing(timers: Timer[], now: Date): Timer[] {
	return soonestFirst(timers).filter((t) => sinceEnd(t, now) >= 0 && !isCleared(t, now));
}

/** Whether to play the ring now: a timer finished in the last 2 minutes, and the last ring was at least 5 seconds ago. */
export function soundDue(timers: Pick<Timer, 'endsAt'>[], now: Date, lastRang: Date | null): boolean {
	if (lastRang && now.getTime() - lastRang.getTime() < RING_REPEAT_MS) return false;
	return timers.some((t) => {
		const since = sinceEnd(t, now);
		return since >= 0 && since < RING_SOUND_MS;
	});
}

/** How long ago it finished, as m:ss. */
export function finishedAgo(timer: Pick<Timer, 'endsAt'>, now: Date): string {
	return formatLeft(Math.max(0, Math.floor(sinceEnd(timer, now) / 1000)));
}

/**
 * Whether the screen stays lit in Lights out hours: from a minute before a timer finishes (as for an alarm), while it
 * rings, until it clears. A timer with longer to run doesn't (AB#211).
 */
export function keepsScreenLit(timers: Timer[], now: Date): boolean {
	return timers.some((t) => !isCleared(t, now) && sinceEnd(t, now) >= -LIGHT_BEFORE_MS);
}
