import { hubDatabase } from '../hub-db.ts';
import { now } from '../now.ts';
import { createAlarms, type Alarms } from './alarms.ts';

let alarms: Alarms | undefined;

/** The Hub's alarms, in its database. */
export function hubAlarms(): Alarms {
	return (alarms ??= createAlarms({ db: hubDatabase(), clock: now }));
}
