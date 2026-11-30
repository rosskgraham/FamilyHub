import { HUB_NOW } from '$app/env/private';

/** The current moment, or HUB_NOW when the screenshot tests pin the time. */
export function now(): Date {
	return HUB_NOW ? new Date(HUB_NOW) : new Date();
}

/**
 * A number from 0 up to but not including 1, for a guest's practice day (AB#114). When HUB_NOW pins the time, for the
 * tests, it's always one half, so a screenshot shows the same practice day each time.
 */
export function randomNumber(): number {
	return HUB_NOW ? 0.5 : Math.random();
}
