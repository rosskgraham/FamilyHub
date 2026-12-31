import { describe, expect, it } from 'vitest';
import { placeText, type CarPlace } from './car-place.ts';

describe('placeText', () => {
	const words = (place: CarPlace) => {
		const { bold, rest } = placeText(place);
		return rest === null ? bold : `${bold} · ${rest}`;
	};
	const away = { kind: 'away', address: 'Orchard Way, Sampleton', map: null } as const;

	it.each<[string, CarPlace]>([
		['Parked · Orchard Way, Sampleton', { ...away, seen: 'parked' }],
		['Parked', { ...away, seen: 'parked', address: null }],
		['On the move · last parked here', { ...away, seen: 'moving' }],
		['Last seen · Orchard Way, Sampleton', { ...away, seen: 'last-seen' }],
		['Last seen', { ...away, seen: 'last-seen', address: null }],
		['At home', { kind: 'home', seen: 'parked' }],
		['On the move · last parked at home', { kind: 'home', seen: 'moving' }],
		['Last seen · at home', { kind: 'home', seen: 'last-seen' }],
		['On the move', { kind: 'unknown', moving: true }],
		['Where it is isn’t known', { kind: 'unknown', moving: false }]
	])('says “%s”', (text, place) => {
		expect(words(place)).toBe(text);
	});
});
