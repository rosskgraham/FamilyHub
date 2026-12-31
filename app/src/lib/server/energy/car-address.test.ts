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
		// The street given twice (AB#225): in one part,
		['Orchard Way Orchard Way, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way Orchard Way, Sampleton', 'Orchard Way, Sampleton'],
		['Orchard Way  ORCHARD   way, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way 12 Orchard Way, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way 12 Orchard Way 12, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way ZZ1 1ZZ Orchard Way, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way ZZ1 Orchard Way, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Samplegate Samplegate, ZZ1 1ZZ Sampleton, United Kingdom', 'Samplegate, Sampleton'],
		['2nd Avenue 2nd Avenue, ZZ1 1ZZ Sampleton, United Kingdom', '2nd Avenue, Sampleton'],
		// in the next,
		['Orchard Way, Orchard Way, ZZ1 1ZZ Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, orchard  way, ZZ1 1ZZ, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, Orchard Way ZZ1 1ZZ, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, Orchard Way ZZ1, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, Orchard Way 12, Little Sample, Sampleton, ZZ1 1ZZ', 'Orchard Way, Sampleton'],
		['Orchard Way 12, Orchard Way ZZ1 1ZZ, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Orchard Way, 12, Orchard Way ZZ1 1ZZ, Sampleton, United Kingdom', 'Orchard Way, Sampleton'],
		['Samplegate, Samplegate ZZ1 1ZZ, Sampleton, United Kingdom', 'Samplegate, Sampleton'],
		['Orchard Way, Orchard Way, Sampleton', 'Orchard Way, Sampleton'],
		// and with no town.
		['Orchard Way, Orchard Way ZZ1 1ZZ, United Kingdom', 'Orchard Way'],
		['Orchard Way Orchard Way, United Kingdom', 'Orchard Way'],
		// Not the same name twice, or a town named as its street is.
		['Sample Sample Road, ZZ1 1ZZ Sampleton, United Kingdom', 'Sample Sample Road, Sampleton'],
		['Sample Sample Road 12, ZZ1 1ZZ Sampleton, United Kingdom', 'Sample Sample Road, Sampleton'],
		['Sampleton, ZZ1 1ZZ Sampleton, United Kingdom', 'Sampleton, Sampleton'],
		['Sampleton 12, Sampleton ZZ1 1ZZ, United Kingdom', 'Sampleton, Sampleton'],
		['Sampleton, Sampleton, United Kingdom', 'Sampleton, Sampleton'],
		['Sampleton, Sampleton', 'Sampleton, Sampleton'],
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
