import type { DayKey } from './time.ts';

/** The header's countdown to Christmas (AB#156): the days left, or Christmas Day itself. */
export type Countdown = { kind: 'days'; days: number } | { kind: 'today' };

/** From 1 December: 24 days, down to 1 on Christmas Eve, then Christmas Day. Nothing from 26 December to 30 November. */
export function christmasCountdown(key: DayKey): Countdown | null {
	const [, month, day] = key.split('-').map(Number);
	if (month !== 12 || day > 25) return null;
	return day === 25 ? { kind: 'today' } : { kind: 'days', days: 25 - day };
}

/** What the header shows: the countdown steps aside while a timer runs or rings, so it never crowds the timer's chip. */
export function headerCountdown(key: DayKey, timer: unknown): Countdown | null {
	return timer ? null : christmasCountdown(key);
}

/** What a screen reader hears. */
export function countdownName(countdown: Countdown): string {
	if (countdown.kind === 'today') return 'Christmas Day';
	return `${countdown.days} ${countdown.days === 1 ? 'day' : 'days'} to Christmas`;
}
