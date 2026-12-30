// Dates and repeats for To-dos (AB#120, design mockup boards A to D). A due date is the Household's local date as
// YYYY-MM-DD, which the backend never interprets; the phone's own date is the Household's. A repeat is one of the
// presets the backend accepts (AB#119), stored as an RRULE such as FREQ=WEEKLY;BYDAY=FR. The backend decides
// where a repeat goes next; the phone works it out the same way only to show a change it hasn't sent yet, and the
// next date that Skip this one would move to.

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export { WEEKDAYS };

const DAY_NAMES: Record<Weekday, string> = {
	MO: 'Monday',
	TU: 'Tuesday',
	WE: 'Wednesday',
	TH: 'Thursday',
	FR: 'Friday',
	SA: 'Saturday',
	SU: 'Sunday'
};
const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];
const NTH: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' };

/** A preset repeat, or every N days, weeks or months (AB#171), as read from its RRULE. */
export type Rule =
	| { kind: 'daily' }
	| { kind: 'weekly'; days: Weekday[] }
	| { kind: 'fortnightly'; days: Weekday[] }
	| { kind: 'monthly-date'; day: number }
	| { kind: 'monthly-weekday'; nth: 1 | 2 | 3 | 4 | -1; day: Weekday }
	| { kind: 'yearly'; month?: number; day?: number }
	| { kind: 'every-days'; n: number }
	| { kind: 'every-weeks'; n: number; days: Weekday[] }
	| { kind: 'every-months'; n: number; day: number };

export type Unit = 'days' | 'weeks' | 'months';
/** Every N days, weeks or months, as the picker holds it. */
export interface Every {
	n: number;
	unit: Unit;
}
// The most N can be in each unit, as the backend has it. Every N months goes only to the 28th (Ross, 16 Dec 2026):
// every 2 months from the 31st would skip to August.
const MOST: Record<Unit, number> = { days: 365, weeks: 52, months: 12 };
const LAST_EVERY_MONTHS_DAY = 28;

// Dates are worked out at noon UTC, so no clock change or time zone moves them a day.
function utc(date: string): Date {
	return new Date(`${date}T12:00:00Z`);
}

function iso(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/** The phone's date now, as YYYY-MM-DD. */
export function todayOf(time: number = Date.now()): string {
	const now = new Date(time);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(date: string, days: number): string {
	const moved = utc(date);
	moved.setUTCDate(moved.getUTCDate() + days);
	return iso(moved);
}

function daysBetween(from: string, to: string): number {
	return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
}

function monthsBetween(from: string, to: string): number {
	const a = parts(from);
	const b = parts(to);
	return (b.year - a.year) * 12 + b.month - a.month;
}

function weekdayOf(date: string): Weekday {
	return WEEKDAYS[(utc(date).getUTCDay() + 6) % 7]!;
}

function mondayOf(date: string): string {
	return addDays(date, -WEEKDAYS.indexOf(weekdayOf(date)));
}

function daysInMonth(date: string): number {
	const d = utc(date);
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

function parts(date: string): { year: number; month: number; day: number } {
	const [year, month, day] = date.split('-').map(Number) as [number, number, number];
	return { year, month, day };
}

/** "Mon 30 Nov", for a group of To-dos coming up and the next date after a skip. */
export function dayTitle(date: string): string {
	const d = utc(date);
	return `${DAY_NAMES[weekdayOf(date)].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!.slice(0, 3)}`;
}

/** "Sunday 29 November", for the day a photo was taken (AB#147). */
export function longDayTitle(date: string): string {
	const d = utc(date);
	return `${DAY_NAMES[weekdayOf(date)]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!}`;
}

/** "3 days late", for a To-do due before today. */
export function lateBy(due: string, today: string): string {
	const days = daysBetween(due, today);
	return days === 1 ? '1 day late' : `${days} days late`;
}

function ordinal(n: number): string {
	const tens = n % 100;
	const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
	return `${n}${suffix}`;
}

function listed(words: string[]): string {
	return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** Reads one of the presets' RRULEs, or null for one that isn't. */
export function parseRepeat(repeat: string): Rule | null {
	const fields = new Map<string, string>();
	for (const part of repeat.replace(/^RRULE:/i, '').split(';')) {
		const [key, value] = part.split('=');
		if (key && value) fields.set(key.toUpperCase(), value.toUpperCase());
	}
	const interval = Number(fields.get('INTERVAL') ?? '1');
	const byDay = fields.get('BYDAY')?.split(',') ?? [];
	const days = byDay.filter((day): day is Weekday => (WEEKDAYS as readonly string[]).includes(day));
	const every = (unit: Unit) => Number.isInteger(interval) && interval >= 2 && interval <= MOST[unit];
	switch (fields.get('FREQ')) {
		case 'DAILY':
			if (interval === 1) return { kind: 'daily' };
			return every('days') ? { kind: 'every-days', n: interval } : null;
		case 'WEEKLY': {
			if (!days.length || days.length !== byDay.length) return null;
			const ordered = WEEKDAYS.filter((day) => days.includes(day));
			if (interval === 1) return { kind: 'weekly', days: ordered };
			if (interval === 2) return { kind: 'fortnightly', days: ordered };
			return every('weeks') ? { kind: 'every-weeks', n: interval, days: ordered } : null;
		}
		case 'MONTHLY': {
			if (interval !== 1) {
				const date = Number(fields.get('BYMONTHDAY'));
				const onDate = Number.isInteger(date) && date >= 1 && date <= LAST_EVERY_MONTHS_DAY;
				return every('months') && onDate && !byDay.length ? { kind: 'every-months', n: interval, day: date } : null;
			}
			const date = Number(fields.get('BYMONTHDAY'));
			if (date >= 1 && date <= 31) return { kind: 'monthly-date', day: date };
			const match = /^(-1|[1-4])(MO|TU|WE|TH|FR|SA|SU)$/.exec(byDay.join(','));
			return match ? { kind: 'monthly-weekday', nth: Number(match[1]) as 1 | -1, day: match[2] as Weekday } : null;
		}
		case 'YEARLY': {
			if (interval !== 1) return null;
			const month = fields.has('BYMONTH') ? Number(fields.get('BYMONTH')) : undefined;
			const day = fields.has('BYMONTHDAY') ? Number(fields.get('BYMONTHDAY')) : undefined;
			return { kind: 'yearly', month, day };
		}
		default:
			return null;
	}
}

/** The RRULE for a preset, in the form the backend keeps. */
export function formatRepeat(rule: Rule): string {
	switch (rule.kind) {
		case 'daily':
			return 'FREQ=DAILY';
		case 'weekly':
			return `FREQ=WEEKLY;BYDAY=${rule.days.join(',')}`;
		case 'fortnightly':
			return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${rule.days.join(',')}`;
		case 'monthly-date':
			return `FREQ=MONTHLY;BYMONTHDAY=${rule.day}`;
		case 'monthly-weekday':
			return `FREQ=MONTHLY;BYDAY=${rule.nth}${rule.day}`;
		case 'yearly':
			return rule.month && rule.day ? `FREQ=YEARLY;BYMONTH=${rule.month};BYMONTHDAY=${rule.day}` : 'FREQ=YEARLY';
		case 'every-days':
			return `FREQ=DAILY;INTERVAL=${rule.n}`;
		case 'every-weeks':
			return `FREQ=WEEKLY;INTERVAL=${rule.n};BYDAY=${rule.days.join(',')}`;
		case 'every-months':
			return `FREQ=MONTHLY;INTERVAL=${rule.n};BYMONTHDAY=${rule.day}`;
	}
}

function words(rule: Rule, due: string): string {
	switch (rule.kind) {
		case 'daily':
			return 'Every day';
		case 'weekly':
			return `Every week on ${listed(rule.days.map((day) => DAY_NAMES[day]))}`;
		case 'fortnightly':
			return `Every 2 weeks on ${listed(rule.days.map((day) => DAY_NAMES[day]))}`;
		case 'monthly-date':
			return `Every month on the ${ordinal(rule.day)}`;
		case 'monthly-weekday':
			return `Every month on the ${NTH[rule.nth]} ${DAY_NAMES[rule.day]}`;
		case 'yearly': {
			const { month, day } = rule.month && rule.day ? { month: rule.month, day: rule.day } : parts(due);
			return `Every year on ${day} ${MONTHS[month - 1]}`;
		}
		case 'every-days':
			return `Every ${rule.n} days`;
		case 'every-weeks':
			return `Every ${rule.n} weeks on ${listed(rule.days.map((day) => DAY_NAMES[day]))}`;
		case 'every-months':
			return `Every ${rule.n} months on the ${ordinal(rule.day)}`;
	}
}

/** A repeat in words, as under a repeating To-do: "Every week on Friday". */
export function describeRepeat(repeat: string, due: string): string {
	const rule = parseRepeat(repeat);
	return rule ? words(rule, due) : 'Repeats';
}

export interface Preset {
	label: string;
	/** The RRULE, or null for Doesn't repeat. */
	repeat: string | null;
}

/** The presets to pick from, worded from the date the repeat starts on (board C). */
export function presets(due: string): Preset[] {
	const day = weekdayOf(due);
	const { day: date } = parts(due);
	const nth = Math.ceil(date / 7);
	const rules: Rule[] = [
		{ kind: 'daily' },
		{ kind: 'weekly', days: [day] },
		{ kind: 'fortnightly', days: [day] },
		{ kind: 'monthly-date', day: date }
	];
	if (nth <= 4) rules.push({ kind: 'monthly-weekday', nth: nth as 1 | 2 | 3 | 4, day });
	if (date + 7 > daysInMonth(due)) rules.push({ kind: 'monthly-weekday', nth: -1, day });
	rules.push({ kind: 'yearly' });
	return [
		{ label: 'Doesn’t repeat', repeat: null },
		...rules.map((rule) => ({ label: words(rule, due), repeat: formatRepeat(rule) }))
	];
}

/** A weekly repeat on other days of the week, in week order. With no days, it's unchanged. */
export function withDays(repeat: string, days: Weekday[]): string {
	const rule = parseRepeat(repeat);
	if (rule?.kind !== 'weekly' || !days.length) return repeat;
	return formatRepeat({ kind: 'weekly', days: WEEKDAYS.filter((day) => days.includes(day)) });
}

/** The weekly repeat's days, or null for a repeat that isn't weekly. */
export function weeklyDays(repeat: string | null): Weekday[] | null {
	const rule = repeat ? parseRepeat(repeat) : null;
	return rule?.kind === 'weekly' ? rule.days : null;
}

function occurs(rule: Rule, date: string, anchor: string): boolean {
	const day = weekdayOf(date);
	const { month, day: dayOfMonth } = parts(date);
	switch (rule.kind) {
		case 'daily':
			return true;
		case 'weekly':
			return rule.days.includes(day);
		case 'fortnightly':
			// Weeks run Monday to Sunday, counted from the due date's, as python-dateutil counts them.
			return rule.days.includes(day) && (daysBetween(mondayOf(anchor), mondayOf(date)) / 7) % 2 === 0;
		case 'monthly-date':
			return dayOfMonth === rule.day;
		case 'monthly-weekday':
			if (day !== rule.day) return false;
			return rule.nth === -1 ? dayOfMonth + 7 > daysInMonth(date) : Math.ceil(dayOfMonth / 7) === rule.nth;
		case 'yearly': {
			const start = rule.month && rule.day ? { month: rule.month, day: rule.day } : parts(anchor);
			return month === start.month && dayOfMonth === start.day;
		}
		// Counted from the due date, as python-dateutil counts them: days from it, weeks from its Monday, months from
		// its month.
		case 'every-days':
			return daysBetween(anchor, date) % rule.n === 0;
		case 'every-weeks':
			return rule.days.includes(day) && (daysBetween(mondayOf(anchor), mondayOf(date)) / 7) % rule.n === 0;
		case 'every-months':
			return dayOfMonth === rule.day && monthsBetween(anchor, date) % rule.n === 0;
	}
}

/**
 * Where a repeating To-do goes after its occurrence on due is ticked off or skipped: the first date in its repeat
 * after due that isn't before today, so missed ones don't pile up (AB#119). Null for a repeat it doesn't know.
 */
export function nextDue(repeat: string, due: string, today: string): string | null {
	const rule = parseRepeat(repeat);
	if (!rule) return null;
	let date = addDays(due, 1);
	if (date < today) date = today;
	// Every preset comes round within 8 years, even 29 February.
	for (let i = 0; i < 366 * 8; i++, date = addDays(date, 1)) {
		if (occurs(rule, date, due)) return date;
	}
	return null;
}

/**
 * The repeat after its To-do's date changes, so it never names a day the date isn't on (AB#120 review). A weekly or
 * every-2-weeks repeat on one day moves to the new date's weekday; one on several days gains it, keeping the others.
 * A monthly one moves to the new date's day of the month, or its weekday and place in the month (the third
 * Thursday), staying the last if it was and the new date is in its month's last week. Every N weeks moves as every 2
 * weeks does, and every N months to the new day of the month, or stops (null) past the 28th, where it can't go
 * (AB#171). Others are left as they are.
 */
export function repeatFor(repeat: string, due: string): string | null {
	const rule = parseRepeat(repeat);
	const day = weekdayOf(due);
	const { day: date } = parts(due);
	if (rule?.kind === 'monthly-date') return formatRepeat({ kind: 'monthly-date', day: date });
	if (rule?.kind === 'every-months') {
		return date > LAST_EVERY_MONTHS_DAY ? null : formatRepeat({ ...rule, day: date });
	}
	if (rule?.kind === 'monthly-weekday') {
		const inLastWeek = date + 7 > daysInMonth(due);
		const nth = Math.ceil(date / 7);
		const place = (rule.nth === -1 && inLastWeek) || nth === 5 ? -1 : (nth as 1 | 2 | 3 | 4);
		return formatRepeat({ kind: 'monthly-weekday', nth: place, day });
	}
	if (rule?.kind !== 'weekly' && rule?.kind !== 'fortnightly' && rule?.kind !== 'every-weeks') return repeat;
	if (rule.days.includes(day)) return repeat;
	const days = rule.days.length === 1 ? [day] : WEEKDAYS.filter((d) => d === day || rule.days.includes(d));
	return formatRepeat({ ...rule, days });
}

/** The units every N can be in from a date: months only up to the 28th. */
export function everyUnits(due: string): Unit[] {
	return parts(due).day > LAST_EVERY_MONTHS_DAY ? ['days', 'weeks'] : ['days', 'weeks', 'months'];
}

/** A number kept from 2 to its unit's most, as a whole number. */
export function keptEvery({ n, unit }: Every): Every {
	return { n: Math.min(Math.max(Math.round(n) || 2, 2), MOST[unit]), unit };
}

/**
 * The rule for every N days, weeks or months from a date, N kept from 2 to the unit's most: weeks on the date's
 * weekday, months on its day of the month. Every 2 weeks is the preset's rule, as it's spelled the same.
 */
export function everyRepeat(every: Every, due: string): string {
	const { n: count, unit } = keptEvery(every);
	if (unit === 'days') return formatRepeat({ kind: 'every-days', n: count });
	if (unit === 'weeks') {
		const days = [weekdayOf(due)];
		return formatRepeat(count === 2 ? { kind: 'fortnightly', days } : { kind: 'every-weeks', n: count, days });
	}
	return formatRepeat({ kind: 'every-months', n: count, day: parts(due).day });
}

/** Every N days, weeks or months read back from a repeat, or null for a preset or none. */
export function everyOf(repeat: string | null): Every | null {
	const rule = repeat ? parseRepeat(repeat) : null;
	if (rule?.kind === 'every-days') return { n: rule.n, unit: 'days' };
	if (rule?.kind === 'every-weeks') return { n: rule.n, unit: 'weeks' };
	if (rule?.kind === 'every-months') return { n: rule.n, unit: 'months' };
	return null;
}

/** "60 days", for a quick pick. */
export function everyWords({ n, unit }: Every): string {
	return `${n} ${unit}`;
}

/** The quick picks for every N from a date: 3 months only where months can be. */
export function quickPicks(due: string): Every[] {
	const picks: Every[] = [28, 30, 56, 60, 90].map((n) => ({ n, unit: 'days' }));
	if (everyUnits(due).includes('months')) picks.push({ n: 3, unit: 'months' });
	return picks;
}

/** "5 Dec", for the date of a result in a heading (AB#216). */
export function shortDate(date: string): string {
	const d = utc(date);
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!.slice(0, 3)}`;
}

/** "14 Sep 2026", for the date of a PB on its card (AB#216). */
export function fullDate(date: string): string {
	return `${shortDate(date)} ${utc(date).getUTCFullYear()}`;
}
