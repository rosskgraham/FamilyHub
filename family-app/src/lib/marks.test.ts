import { describe, expect, it } from 'vitest';
import { formatMargin, formatMark, parseMark } from './marks.ts';

describe('reading a mark as typed', () => {
	it('reads minutes, seconds and hundredths as seconds', () => {
		expect(parseMark('4:39.80', 'time')).toBe(279.8);
		expect(parseMark('2:14.90', 'time')).toBe(134.9);
	});

	it('reads minutes and seconds with no hundredths', () => {
		expect(parseMark('18:52', 'time')).toBe(1132);
	});

	it('reads seconds alone', () => {
		expect(parseMark('12.51', 'time')).toBe(12.51);
		expect(parseMark('12', 'time')).toBe(12);
	});

	it('reads hours for a long run', () => {
		expect(parseMark('1:02:03', 'time')).toBe(3723);
	});

	it('reads a distance in metres, with or without the m', () => {
		expect(parseMark('1.61', 'distance')).toBe(1.61);
		expect(parseMark('1.61m', 'distance')).toBe(1.61);
		expect(parseMark(' 5 ', 'distance')).toBe(5);
	});

	it('refuses nonsense', () => {
		for (const text of [
			'',
			'fast',
			'4:7',
			'4:61',
			'4:39.805',
			'-12.5',
			'0',
			'0:00',
			'1,61',
			'4::39',
			'12.',
			'1:2:3:4'
		]) {
			expect(parseMark(text, 'time'), text).toBeNull();
		}
		for (const text of ['', 'high', '0', '1.617', '-1.5', '1:61', '1.6 m m']) {
			expect(parseMark(text, 'distance'), text).toBeNull();
		}
	});
});

describe('showing a mark as it is written on the results', () => {
	it('shows a time under a minute as seconds with hundredths', () => {
		expect(formatMark(12.51, 'time')).toBe('12.51');
		expect(formatMark(12.1, 'time')).toBe('12.10');
	});

	it('shows a longer time as minutes and seconds, with hundredths only if it has them', () => {
		expect(formatMark(279.8, 'time')).toBe('4:39.80');
		expect(formatMark(1132, 'time')).toBe('18:52');
		expect(formatMark(60, 'time')).toBe('1:00');
		expect(formatMark(3723, 'time')).toBe('1:02:03');
	});

	it('shows a distance in metres', () => {
		expect(formatMark(1.61, 'distance')).toBe('1.61m');
		expect(formatMark(5, 'distance')).toBe('5.00m');
	});

	it('is the other way of reading, for what was typed', () => {
		for (const text of ['4:39.80', '18:52', '12.51', '1:02:03']) {
			expect(formatMark(parseMark(text, 'time')!, 'time')).toBe(text);
		}
		expect(formatMark(parseMark('1.61', 'distance')!, 'distance')).toBe('1.61m');
	});
});

describe('showing how much better a mark is', () => {
	it('says seconds for a time, to the hundredth', () => {
		expect(formatMargin(1.47, 'time')).toBe('1.47s');
		expect(formatMargin(0.3, 'time')).toBe('0.30s');
	});

	it('says minutes for a long gap in time', () => {
		expect(formatMargin(75, 'time')).toBe('1:15');
	});

	it('says metres for a distance', () => {
		expect(formatMargin(0.03, 'distance')).toBe('0.03m');
	});
});
