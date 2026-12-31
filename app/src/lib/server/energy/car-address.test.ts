import { describe, expect, it } from 'vitest';
import { streetAndTown } from './car-address.ts';

// Every address here is made up, except Škoda's own example.
describe('streetAndTown', () => {
	it.each([
		// As Škoda documents it.
		['Prazska 4A, 10200 Prague, Czech Republic', 'Prazska, Prague'],
		['Orchard Way 12, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, 12, ZZ1 1ZZ, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		// As UK addresses are usually written.
		['12 Orchard Way, Sampleton ZZ11 1ZZ, UK', 'Orchard Way, Sampleton'],
		['12-14 Orchard Way, Sampleton, ZZ1A 1ZZ, UK', 'Orchard Way, Sampleton'],
		['12, Orchard Way, Little Sample, Sampleton, zz1 1zz', 'Orchard Way, Sampleton'],
		['Flat 3, 12b Orchard Way, Sampleton, Sampleshire ZZ11ZZ, England', 'Orchard Way, Sampleshire'],
		['Rose Cottage, Orchard Way, Sampleton, ZZ1 1ZZ, Sampleshire, UK', 'Orchard Way, Sampleton'],
		['Orchard Way 4 A, Sampleton ZZ1, United Kingdom', 'Orchard Way, Sampleton'],
		['No. 7 Orchard Way, Sampleton', 'Orchard Way, Sampleton'],
		['1012 AB Sampledam, Netherlands', 'Sampledam, Netherlands'],
		// A road's own number, and a street that's named by one.
		['A38 12, ZZ1 1ZZ Sampleton, United Kingdom', 'A38, Sampleton'],
		['5 2nd Avenue, Sampleton, UK', '2nd Avenue, Sampleton'],
		// Only one of the two.
		['ZZ1 1ZZ Sampleton, United Kingdom', 'Sampleton'],
		['Orchard Way 12, ZZ1 1ZZ, United Kingdom', 'Orchard Way'],
		['12, ZZ1 1ZZ, United Kingdom', null],
		['United Kingdom', null],
		[' , ', null],
		[null, null]
	])('makes %j into %j', (given, shown) => {
		expect(streetAndTown(given)).toBe(shown);
	});
});
