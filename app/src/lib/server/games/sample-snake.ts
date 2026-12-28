import { addDays, type DayKey } from '#lib/time.ts';
import type { GameStore } from './store.ts';

// Sample scores at Snake (AB#203). Today they're the prototype's: Leo has the best, then Maya and Ross, and Sam hasn't
// played. Maya had yesterday's best.
export function seedSnakeSample(store: GameStore, day: DayKey): void {
	const score = (member: string, d: DayKey, score: number) =>
		store.recordScore({ day: d, member, score, at: `${d}T07:00:00.000Z` });
	score('maya', addDays(day, -1), 12);
	score('leo', addDays(day, -1), 8);
	score('ross', day, 6);
	score('maya', day, 9);
	score('leo', day, 14);
}
