import { describe, expect, it } from 'vitest';
import { formatSince, worstFirst, worstLevel, type AttentionItem } from './attention.ts';

const item = (level: AttentionItem['level'], since: string, kind = `${level}@${since}`): AttentionItem => ({
	kind,
	level,
	what: kind,
	means: '',
	todo: '',
	since
});

describe('worstFirst', () => {
	it('puts red before amber, then the oldest first', () => {
		const items = [
			item('amber', '2026-10-28T06:00:00Z'),
			item('red', '2026-10-28T07:00:00Z'),
			item('red', '2026-10-27T21:00:00Z')
		];
		expect(worstFirst(items).map((i) => i.kind)).toEqual([
			'red@2026-10-27T21:00:00Z',
			'red@2026-10-28T07:00:00Z',
			'amber@2026-10-28T06:00:00Z'
		]);
	});
});

describe('worstLevel', () => {
	it('is null with nothing to show', () => {
		expect(worstLevel([])).toBeNull();
	});

	it('is red when any item is red', () => {
		expect(worstLevel([item('amber', '2026-10-28T06:00:00Z'), item('red', '2026-10-28T07:00:00Z')])).toBe('red');
	});

	it('is amber when every item only needs watching', () => {
		expect(worstLevel([item('amber', '2026-10-28T06:00:00Z')])).toBe('amber');
	});
});

describe('formatSince', () => {
	const now = new Date('2026-10-28T08:15:00Z');

	it('gives the time for today', () => {
		expect(formatSince('2026-10-28T07:40:00Z', now)).toBe('Since 07:40');
	});

	it('says yesterday', () => {
		expect(formatSince('2026-10-27T21:14:00Z', now)).toBe('Since yesterday 21:14');
	});

	it('gives the date before that', () => {
		expect(formatSince('2026-10-26T21:14:00Z', now)).toBe('Since 26 October 21:14');
	});

	it('follows the clock format', () => {
		expect(formatSince('2026-10-28T07:40:00Z', now, '12h')).toBe('Since 7:40 am');
	});
});
