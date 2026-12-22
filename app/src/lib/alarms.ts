import { addDays, dayKey, formatWeekday, ukTime, weekday, type ClockFormat } from './time.ts';

// Reminders at a time of day (AB#153), called alarms on the screen: once, or on chosen days of the week, set at the Hub
// and kept by its server. Times are UK wall-clock times, so 08:15 rings at 08:15 either side of a clock change. They
// ring like a finished timer (AB#152): the whole screen, a ring for 2 minutes, silent until Stop, clearing after 30.

export interface Alarm {
	id: number;
	/** UK wall-clock time, `HH:mm`. */
	time: string;
	/** Days it repeats on, 0 for Monday to 6 for Sunday; empty means once. */
	days: number[];
	name: string | null;
	enabled: boolean;
	/** When it next rings, or is ringing, an ISO time; null when it's switched off. */
	nextAt: string | null;
}

export const MAX_ALARMS = 20;
export const MAX_NAME = 20;
export const NAME_CHIPS = ['Leave for school', 'Bins out'];
export const SNOOZE_MS = 5 * 60_000;
/** The screen lights this long before an alarm, so it's lit when it rings. */
export const LIGHT_BEFORE_MS = 60_000;
/** How long an alarm nobody stopped goes on ringing before it clears itself. */
export const ALARM_CLEAR_MS = 30 * 60_000;
export const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function isTime(value: unknown): value is string {
	return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Days as a sorted list of distinct 0 to 6, or null if it isn't one. */
export function cleanDays(value: unknown): number[] | null {
	if (!Array.isArray(value)) return null;
	if (!value.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
	return [...new Set(value as number[])].sort((a, b) => a - b);
}

/** A name trimmed, or null for none; also null if it's over 20 characters. */
export function cleanName(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	return name && name.length <= MAX_NAME ? name : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The hour one later or earlier, wrapping round midnight; the minute stays. */
export function stepHour(time: string, direction: 1 | -1): string {
	const [h, m] = time.split(':').map(Number) as [number, number];
	return `${pad((h + direction + 24) % 24)}:${pad(m)}`;
}

/** The minute one later or earlier, wrapping 59 to 00 and back; the hour stays. */
export function stepMinute(time: string, direction: 1 | -1): string {
	const [h, m] = time.split(':').map(Number) as [number, number];
	return `${pad(h)}:${pad((m + direction + 60) % 60)}`;
}

/** The hour as the Household's clock shows it, with its small label: "07" and "hour", or "7" and "hour pm". */
export function hourShown(time: string, format: ClockFormat): { text: string; label: string } {
	const h = Number(time.slice(0, 2));
	if (format === '24h') return { text: pad(h), label: 'hour' };
	return { text: String(h % 12 || 12), label: h < 12 ? 'hour am' : 'hour pm' };
}

/**
 * The first time after `after` that `time` comes round on one of `days` (any day when none), by the UK wall clock. A
 * time the clock skips on the day it goes forward rings once that day; one it repeats rings once, not twice.
 */
export function nextRing(time: string, days: number[], after: Date): Date {
	let key = dayKey(after);
	for (let i = 0; i < 9; i++, key = addDays(key, 1)) {
		if (days.length > 0 && !days.includes(weekday(key))) continue;
		const at = ukTime(key, time);
		if (at.getTime() > after.getTime()) return at;
	}
	throw new Error('No next ring found');
}

const since = (alarm: Alarm, now: Date) => now.getTime() - new Date(alarm.nextAt!).getTime();

/** Ringing now: it's time, and it's less than 30 minutes since. */
export function isRinging(alarm: Alarm, now: Date): boolean {
	if (!alarm.enabled || !alarm.nextAt) return false;
	const s = since(alarm, now);
	return s >= 0 && s < ALARM_CLEAR_MS;
}

/** The alarms ringing now, the earliest first. */
export function ringingAlarms(alarms: Alarm[], now: Date): Alarm[] {
	return alarms.filter((a) => isRinging(a, now)).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!) || a.id - b.id);
}

/** Whether the screen should be lit for an alarm: from a minute before it rings until it's stopped or cleared. */
export function litForAlarm(alarms: Alarm[], now: Date): boolean {
	return alarms.some((a) => {
		if (!a.enabled || !a.nextAt) return false;
		const s = since(a, now);
		return s >= -LIGHT_BEFORE_MS && s < ALARM_CLEAR_MS;
	});
}

/** For example "Mon–Fri", "Weekends", "Wednesdays", "Mon, Wed, Fri" or "Once". */
export function describeDays(days: number[]): string {
	const sorted = [...days].sort((a, b) => a - b);
	const key = sorted.join('');
	if (sorted.length === 0) return 'Once';
	if (key === '0123456') return 'Every day';
	if (key === '01234') return 'Mon–Fri';
	if (key === '56') return 'Weekends';
	if (sorted.length === 1) return `${DAY_NAMES[sorted[0]!]}s`;
	return sorted.map((d) => DAY_NAMES[d]!.slice(0, 3)).join(', ');
}

/** When it next rings, in words: "today", "tomorrow" or the weekday. */
export function describeNext(alarm: Alarm, now: Date): string {
	if (!alarm.nextAt) return 'off';
	const today = dayKey(now);
	const key = dayKey(new Date(alarm.nextAt));
	if (key === today) return 'today';
	if (key === addDays(today, 1)) return 'tomorrow';
	return formatWeekday(key, 'long');
}

/** What an alarm is called: its name, or "Alarm". */
export function alarmLabel(alarm: Pick<Alarm, 'name'>): string {
	return alarm.name ?? 'Alarm';
}
