// Repeating To-dos (AB#121): reading a repeat, saying it in words and finding its next date, copied from the family
// app's family-app/src/lib/repeats.ts, as matchName is, so the wall says a repeat as the phones do. A repeat is one of
// the presets the backend accepts (AB#119), stored as an RRULE such as FREQ=WEEKLY;BYDAY=FR. The backend decides where
// a repeat goes next; the Hub works it out the same way only for Skip this one's label and to show a change it
// hasn't sent yet. Dates are the Household's local dates, as YYYY-MM-DD.

const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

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

/** A preset repeat, as read from its RRULE. */
export type Rule =
	| { kind: 'daily' }
	| { kind: 'weekly'; days: Weekday[] }
	| { kind: 'fortnightly'; days: Weekday[] }
	| { kind: 'monthly-date'; day: number }
	| { kind: 'monthly-weekday'; nth: 1 | 2 | 3 | 4 | -1; day: Weekday }
	| { kind: 'yearly'; month?: number; day?: number };

// Dates are worked out at noon UTC, so no clock change or time zone moves them a day.
function utc(date: string): Date {
	return new Date(`${date}T12:00:00Z`);
}

function iso(date: Date): string {
	return date.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
	const moved = utc(date);
	moved.setUTCDate(moved.getUTCDate() + days);
	return iso(moved);
}

function daysBetween(from: string, to: string): number {
	return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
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
	switch (fields.get('FREQ')) {
		case 'DAILY':
			return interval === 1 ? { kind: 'daily' } : null;
		case 'WEEKLY': {
			if (!days.length || days.length !== byDay.length) return null;
			const ordered = WEEKDAYS.filter((day) => days.includes(day));
			if (interval === 1) return { kind: 'weekly', days: ordered };
			return interval === 2 ? { kind: 'fortnightly', days: ordered } : null;
		}
		case 'MONTHLY': {
			if (interval !== 1) return null;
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
	}
}

/** A repeat in words, as under a repeating To-do: "Every week on Friday". */
export function describeRepeat(repeat: string, due: string): string {
	const rule = parseRepeat(repeat);
	return rule ? words(rule, due) : 'Repeats';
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
