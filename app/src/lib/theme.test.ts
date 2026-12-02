import { describe, expect, it } from 'vitest';
import { binColours } from './bins.ts';
import { sleepPalette } from './sleep.ts';
import { chosenTheme, memberColours, palettes, themeAt, themes, type Palette } from './theme.ts';

describe('themeAt', () => {
	const sun = { sunrise: '07:05', sunset: '16:40' };

	it.each([
		['2026-10-28T07:04:59Z', 'evening'],
		['2026-10-28T07:05:00Z', 'day'],
		['2026-10-28T16:39:59Z', 'day'],
		['2026-10-28T16:40:00Z', 'evening'],
		['2026-10-28T23:30:00Z', 'evening']
	])('at %s is %s', (at, theme) => {
		expect(themeAt(new Date(at), sun)).toBe(theme);
	});

	it('reads sunrise and sunset as UK times, in summer time too', () => {
		// 20:30 BST is 19:30 UTC.
		expect(themeAt(new Date('2026-06-21T19:30:00Z'), { sunrise: '04:43', sunset: '21:21' })).toBe('day');
		expect(themeAt(new Date('2026-06-21T20:30:00Z'), { sunrise: '04:43', sunset: '21:21' })).toBe('evening');
	});
});

describe('chosenTheme', () => {
	const sun = { sunrise: '07:05', sunset: '16:40' };
	const noon = new Date('2026-10-28T12:00:00Z');
	const night = new Date('2026-10-28T21:00:00Z');

	it('follows the sun on Auto', () => {
		expect(chosenTheme('auto', noon, sun)).toBe('day');
		expect(chosenTheme('auto', night, sun)).toBe('evening');
	});

	it('keeps the Day theme on Light, even at night', () => {
		expect(chosenTheme('light', night, sun)).toBe('day');
	});

	it('keeps the Evening theme on Dark, even at noon', () => {
		expect(chosenTheme('dark', noon, sun)).toBe('evening');
	});
});

// WCAG 2.1 contrast, from https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio
function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (light + 0.05) / (dark + 0.05);
}

// Text, then what it sits on.
const text = (p: Palette): [string, string, string][] => [
	['ink on bg', p.ink, p.bg],
	['ink on card', p.ink, p.card],
	['ink on soft', p.ink, p.soft],
	['ink on a new Shopping item', p.ink, p.flash],
	['ink on segment', p.ink, p.segment],
	['ink on selected', p.ink, p.selected],
	['ink on past', p.ink, p.past],
	['ink on past head', p.ink, p.pastHead],
	['dim on bg', p.dim, p.bg],
	['dim on card', p.dim, p.card],
	['dim on past', p.dim, p.past],
	['on ink', p.onInk, p.ink],
	['on hero', p.onHero, p.hero],
	['hero dim', p.heroDim, p.hero],
	['Stars count', p.starFg, p.starBg],
	['Stars earned', p.starFg, p.bg],
	['warning', p.warnFg, p.warnBg],
	['problem', p.problem, p.card],
	['danger', p.onDanger, p.danger],
	['on peak, as the Settings cog’s amber count', p.onPeak, p.peak],
	['Next cheap', p.cheapFg, p.offPeakBg],
	['Word of the day: right place', p.onWordRight, p.wordRight],
	['Word of the day: in the word', p.onWordPresent, p.wordPresent],
	['Word of the day: not in the word', p.onWordAbsent, p.wordAbsent],
	...memberColours.flatMap((m): [string, string, string][] => [
		[`${m} Event`, p.members[m].fg, p.members[m].bg],
		[`${m} all-day Event`, p.members[m].fg, p.card],
		[`${m} initial`, p.members[m].on, p.members[m].solid]
	])
];

// Shapes that have to be seen, but aren't text: 3:1.
const shapes = (p: Palette): [string, string, string][] => [
	['empty tick box', p.box, p.card],
	['star outline', p.starLine, p.card],
	['Peak line', p.peak, p.card],
	['car plugged in', p.plugged, p.card],
	['car unplugged', p.dim, p.card],
	...binColours.flatMap((bin): [string, string, string][] => {
		const colour = p[`bin${bin[0]!.toUpperCase()}${bin.slice(1)}` as keyof Palette] as string;
		return [
			[`${bin} bin`, colour, p.card],
			[`${bin} bin on a past day`, colour, p.past]
		];
	}),
	['Word of the day right-place tile', p.wordRight, p.card],
	['birthday cake', p.cake, p.card],
	['birthday cake on a past day', p.cake, p.past],
	['chance of rain on card', p.rain, p.card],
	['chance of rain on soft', p.rain, p.soft],
	['birthday candle', p.flame, p.card],
	['birthday candle on a past day', p.flame, p.past],
	['Christmas tree in the header', p.tree, p.bg],
	['Christmas tree star in the header', p.flame, p.bg],
	...(['card', 'offPeakBg', 'slotBg'] as const).flatMap((bg): [string, string, string][] => [
		[`House bar on ${bg}`, p.house, p[bg]],
		[`Car bar on ${bg}`, p.car, p[bg]],
		[`cheap line on ${bg}`, p.cheap, p[bg]]
	]),
	...memberColours.map((m): [string, string, string] => [`${m} badge`, p.members[m].solid, p.card])
];

describe.each(themes)('the %s theme', (theme) => {
	const palette = palettes[theme];

	it.each(text(palette))('has readable text: %s', (_, fg, bg) => {
		expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
	});

	it.each(shapes(palette))('has visible shapes: %s', (_, fg, bg) => {
		expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
	});
});

// Hue in degrees, from 0 (red) through 120 (green) to 240 (blue).
function hue(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
	const max = Math.max(r, g, b);
	const d = max - Math.min(r, g, b);
	if (d === 0) return 0;
	const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return (h * 60 + 360) % 360;
}

describe.each(themes)("Word of the day's colours in the %s theme", (theme) => {
	const p = palettes[theme];

	it('marks a letter in the right place green, with a white letter', () => {
		expect(hue(p.wordRight)).toBeGreaterThanOrEqual(100);
		expect(hue(p.wordRight)).toBeLessThanOrEqual(150);
		expect(p.onWordRight).toBe('#FFFFFF');
	});

	it('keeps in the word orange', () => {
		expect(hue(p.wordPresent)).toBeGreaterThanOrEqual(20);
		expect(hue(p.wordPresent)).toBeLessThanOrEqual(40);
	});

	// Orange and green can look alike to someone red–green colourblind, so they differ in lightness too: 2:1 is
	// a clear step without any hue.
	it.each([
		['in the word', p.wordPresent],
		['not in the word', p.wordAbsent]
	])('keeps the right place apart from %s by lightness', (_, other) => {
		expect(contrast(p.wordRight, other)).toBeGreaterThanOrEqual(2);
	});
});

describe('Word of the day', () => {
	it('uses these greens for the right place', () => {
		expect(palettes.day.wordRight).toBe('#167A3A');
		expect(palettes.evening.wordRight).toBe('#1C8540');
	});
});

describe('Sleep', () => {
	const p = sleepPalette;

	it.each([
		['clock', p.clock],
		['date', p.text],
		['next Event', p.event],
		['hint', p.hint]
	])('has readable text: %s', (_, fg) => {
		expect(contrast(fg, p.bg)).toBeGreaterThanOrEqual(4.5);
	});

	// Sleep draws Members in their Evening colours.
	it.each(memberColours)('has a visible %s badge', (m) => {
		expect(contrast(palettes.evening.members[m].solid, p.bg)).toBeGreaterThanOrEqual(3);
	});
});
