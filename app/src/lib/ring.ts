// The ring for a timer or a reminder: three pairs of beeps, high then higher, made in the browser so there's no sound
// file. Louder and sharper than the Routine chime (chime.ts), to be heard across the kitchen; the ringing screen plays
// it again every few seconds. Settings' Test sound plays it once, to set the screen's volume by.
const PITCHES = [880, 1174.66]; // A, D
const PAIRS = 3;
const BEEP = 0.16;
const STEP = 0.2; // from one beep to the next
const PAUSE = 0.25; // between pairs
const LOUDNESS = 0.5;

/** How long the phrase lasts, in seconds. */
export const RING_LENGTH = PAIRS * (PITCHES.length * STEP + PAUSE);

/**
 * Plays the ring once. The kiosk's Chromium may play sound without a tap (ADR 0009), so a context made with no tap
 * since the page loaded starts at once; elsewhere it may start suspended, and asking it to resume is harmless.
 */
export function ring(
	makeContext: () => AudioContext = () => new AudioContext(),
	later: (fn: () => void, ms: number) => void = setTimeout
): void {
	let context: AudioContext;
	try {
		context = makeContext();
	} catch {
		return;
	}
	if (context.state === 'suspended') context.resume().catch(() => {});
	for (let pair = 0; pair < PAIRS; pair++) {
		PITCHES.forEach((frequency, i) => {
			const start = context.currentTime + pair * (PITCHES.length * STEP + PAUSE) + i * STEP;
			const tone = context.createOscillator();
			const volume = context.createGain();
			// A triangle wave carries better than the chime's sine on a small speaker, without a square's harshness.
			tone.type = 'triangle';
			tone.frequency.value = frequency;
			volume.gain.setValueAtTime(0, start);
			volume.gain.linearRampToValueAtTime(LOUDNESS, start + 0.01);
			volume.gain.setValueAtTime(LOUDNESS, start + BEEP - 0.03);
			volume.gain.exponentialRampToValueAtTime(0.001, start + BEEP);
			tone.connect(volume).connect(context.destination);
			tone.start(start);
			tone.stop(start + BEEP + 0.01);
		});
	}
	later(() => context.close(), (RING_LENGTH + 0.5) * 1000);
}
