import { addDays, type DayKey } from '#lib/time.ts';
import { targetTimeFor } from './clock.ts';
import type { GameStore } from './store.ts';

// Sample games of Stop the clock (AB#132), so the Games Section shows each kind of card. Today Maya's the closest and
// Ross has finished further away, Leo has had one try, and Sam hasn't played. Before today, Maya and Sam played three
// days running and Leo four, so their streaks are four, three and five; Ross is new to it. Maya was the closest
// yesterday and three days ago, and Leo on the days between and before.
export function seedClockSample(store: GameStore, day: DayKey): void {
	/** Tries, each so many hundredths late, or early if it's less than none. */
	const tries = (member: string, d: DayKey, ...late: number[]) => {
		for (const by of late) {
			store.recordTry({ day: d, member, time: targetTimeFor(d) * 100 + by, at: `${d}T07:00:00.000Z` });
		}
	};
	for (let i = 4; i >= 1; i--) {
		const d = addDays(day, -i);
		tries('leo', d, i % 2 ? 40 : 12);
		if (i <= 3) {
			tries('maya', d, i % 2 ? -9 : 35);
			tries('sam', d, -62);
		}
	}
	tries('ross', day, -87, 31, 44);
	tries('maya', day, 52, -23, 8);
	tries('leo', day, -59);
}
