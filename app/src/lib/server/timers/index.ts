import { hubDatabase } from '../hub-db.ts';
import { now } from '../now.ts';
import { createTimers, type Timers } from './timers.ts';

let timers: Timers | undefined;

/** The Hub's timers, in its database. */
export function hubTimers(): Timers {
	return (timers ??= createTimers({ db: hubDatabase(), clock: now }));
}
