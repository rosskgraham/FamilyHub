import { describe, expect, it } from 'vitest';
import { inShoppingOrder, matchName } from './shopping.ts';

describe('matchName', () => {
	it('matches names as the backend does: lowercase, trimmed, runs of spaces collapsed, trailing punctuation off', () => {
		expect(['Milk', ' milk ', 'Milk.', 'MILK!!', 'milk\t'].map(matchName)).toEqual(Array(5).fill('milk'));
		expect(matchName('Washing   up  liquid')).toBe('washing up liquid');
		expect(matchName('Cheese & onion crisps')).toBe('cheese & onion crisps');
	});

	it('keeps plurals apart, and a name that’s all punctuation matches nothing', () => {
		expect(matchName('apple')).not.toBe(matchName('apples'));
		expect(matchName('...')).toBe('');
	});
});

describe('inShoppingOrder', () => {
	const item = (text: string, tickedOff = false) => ({ text, tickedOff });
	const texts = (items: { text: string }[]) => items.map((i) => i.text);

	it('lists what’s still to get A–Z, then what’s ticked off, A–Z among themselves (AB#124)', () => {
		const list = [item('Milk'), item('Wholemeal bread', true), item('Eggs'), item('Apples', true), item('Bananas')];
		expect(texts(inShoppingOrder(list))).toEqual(['Bananas', 'Eggs', 'Milk', 'Apples', 'Wholemeal bread']);
	});

	it('ignores case, accents, and leading spaces and punctuation, so " milk" sorts with "Milk"', () => {
		const list = [item('pasta'), item(' milk'), item('Éclairs'), item('"Bread"'), item('Cheddar'), item('...apples')];
		expect(texts(inShoppingOrder(list))).toEqual(['...apples', '"Bread"', 'Cheddar', 'Éclairs', ' milk', 'pasta']);
		expect(texts(inShoppingOrder([item('Milk'), item(' milk'), item('Lemons'), item('Nuts')]))).toEqual([
			'Lemons',
			'Milk',
			' milk',
			'Nuts'
		]);
	});

	it('keeps whatever else each item carries, and doesn’t change the list it’s given', () => {
		const list = [
			{ id: 'b', text: 'Bread', tickedOff: false, pending: true },
			{ id: 'a', text: 'Apples', tickedOff: false, pending: false }
		];
		expect(inShoppingOrder(list)).toEqual([list[1], list[0]]);
		expect(list.map((i) => i.id)).toEqual(['b', 'a']);
	});
});
