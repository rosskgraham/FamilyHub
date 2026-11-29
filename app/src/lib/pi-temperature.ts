// What a Pi 5 temperature means for whether it needs a fan. Its firmware slows the CPU down from 85 °C.

export const THROTTLE_C = 85;
/** From here it's worth keeping an eye on. */
export const WARM_C = 70;
/** From here it's close to slowing down. */
export const HOT_C = 80;

export type Warmth = 'fine' | 'warm' | 'hot';

/** Under 70 °C is fine without a fan; from 80 °C it's close to slowing down. */
export function warmth(celsius: number): Warmth {
	if (celsius >= HOT_C) return 'hot';
	if (celsius >= WARM_C) return 'warm';
	return 'fine';
}

export const warmthNote: Record<Warmth, string> = {
	fine: 'Fine without a fan.',
	warm: 'Warm. Worth keeping an eye on.',
	hot: `Close to ${THROTTLE_C} °C, where the Pi slows itself down. Add a fan.`
};
