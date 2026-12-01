import { describe, expect, it } from 'vitest';
import { ring, RING_LENGTH } from './ring.ts';

// A stand-in for the browser's AudioContext: it records each tone's pitch, start, stop and loudest volume.
function fakeContext() {
	const tones: { frequency: number; start: number; stop: number; peak: number }[] = [];
	let closed = false;
	let resumed = false;
	const context = {
		currentTime: 10,
		destination: {},
		state: 'suspended',
		resume() {
			resumed = true;
			return Promise.resolve();
		},
		close() {
			closed = true;
			return Promise.resolve();
		},
		createOscillator() {
			const tone = { frequency: 0, start: 0, stop: 0, peak: 0 };
			tones.push(tone);
			return {
				type: '',
				frequency: {
					set value(v: number) {
						tone.frequency = v;
					}
				},
				connect: (gain: { node: { tone?: typeof tone } }) => {
					gain.node.tone = tone;
					return gain;
				},
				start: (t: number) => (tone.start = t),
				stop: (t: number) => (tone.stop = t)
			};
		},
		createGain() {
			const node: { tone?: (typeof tones)[number] } = {};
			const level = (v: number) => {
				if (node.tone) node.tone.peak = Math.max(node.tone.peak, v);
			};
			return {
				node,
				gain: {
					setValueAtTime: level,
					linearRampToValueAtTime: level,
					exponentialRampToValueAtTime: level
				},
				connect: (x: unknown) => x
			};
		}
	};
	return { context: context as unknown as AudioContext, tones, closed: () => closed, resumed: () => resumed };
}

describe('ring', () => {
	it('plays a phrase of beeps, louder than the Routine chime, all within its length', () => {
		const fake = fakeContext();
		ring(() => fake.context, () => {});
		expect(fake.tones.length).toBeGreaterThanOrEqual(6);
		for (const tone of fake.tones) {
			expect(tone.start).toBeGreaterThanOrEqual(10);
			expect(tone.stop).toBeLessThanOrEqual(10 + RING_LENGTH);
			// The chime peaks at 0.25.
			expect(tone.peak).toBeGreaterThan(0.25);
		}
		// Two pitches, back and forth, so it can't be mistaken for the chime.
		expect(new Set(fake.tones.map((t) => t.frequency)).size).toBe(2);
	});

	it('asks a suspended context to start, and closes it once the phrase has played', () => {
		const fake = fakeContext();
		let later: (() => void) | undefined;
		let after = 0;
		ring(
			() => fake.context,
			(fn, ms) => {
				later = fn;
				after = ms;
			}
		);
		expect(fake.resumed()).toBe(true);
		expect(after).toBeGreaterThanOrEqual(RING_LENGTH * 1000);
		expect(fake.closed()).toBe(false);
		later?.();
		expect(fake.closed()).toBe(true);
	});

	it('does nothing where there is no sound', () => {
		expect(() =>
			ring(
				() => {
					throw new Error('no AudioContext');
				},
				() => {}
			)
		).not.toThrow();
	});
});
