// The street and town from Škoda's address for where the car's parked (AB#222), which it documents as "Street, House
// Number, Zip Code, City, Country", such as "Prazska 4A, 10200 Prague, Czech Republic". A UK one could be in another
// order, so this goes by what each part looks like. When unsure it leaves something out: a house number or postcode must
// never reach the screen.

const UK_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;
const DUTCH_POSTCODE = /\b\d{4}\s?[A-Z]{2}\b/g;
const COUNTRY = /^(united kingdom|uk|gb|great britain|england|scotland|wales|cymru|northern ireland)$/i;
// "Flat 3", and the like.
const FLAT = /\b(flat|apartment|apt|unit|suite|room|floor|plot)\.?\s+(\d\w*|[a-z])\b/gi;
// "12", "4A", "4 A", "12-14", "12/3" and "No. 12", but not "1st" or "A38".
const HOUSE_NUMBER = /(?<!\S)(no\.?\s*|#|№)?(?!\d+(st|nd|rd|th)\b)\d\S*(\s[a-z](?!\S))?/gi;

const tidy = (text: string) =>
	text
		.replace(/\s+/g, ' ')
		.replace(/^[\s.;-]+|[\s.;-]+$/g, '')
		.trim();
const withoutPostcode = (part: string) => tidy(part.replace(UK_POSTCODE, ' ').replace(DUTCH_POSTCODE, ' '));
// The first half of a UK postcode, which could also be a road's number, such as "A38".
const HALF_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\b/gi;
// A name that ends like this is a street's, never a town's.
const ROAD = /\s(road|rd|street|st|lane|ln|avenue|ave|way|drive|close|crescent|terrace|court|place|grove)$/i;

/** A name whatever its capitals or spacing. */
const same = (name: string) => name.replace(/\s/g, '').toLowerCase();
/** The name that's all there is in `text`, twice or more, or null: "Sample Sample Road" isn't one. */
function repeated(text: string): string | null {
	const words = text.split(' ');
	for (let i = 1; i < words.length; i++) {
		const name = words.slice(0, i).join(' ');
		if (same(words.slice(i).join('')).replaceAll(same(name), '') === '') return name;
	}
	return null;
}
/** The street in a part, once: with no house number, Škoda can send its name again in the number's place (AB#225). */
function street(part: string): string {
	const name = tidy(withoutPostcode(part).replace(FLAT, ' ').replace(HOUSE_NUMBER, ' '));
	return repeated(name) ?? repeated(tidy(name.replace(HALF_POSTCODE, ' '))) ?? name;
}
/** A part's name to compare, without half a postcode unless that's all there is. */
const nameIn = (part: string) => same(tidy(street(part).replace(HALF_POSTCODE, ' ')) || street(part));
/** Puts a street that comes again in the next part with a name back with the first, if `isStreet` says it's one. */
function joinRepeats(parts: string[], isStreet: (name: string, after: string[]) => boolean): string[] {
	const joined: string[] = [];
	parts.forEach((part, i) => {
		const before = joined.findLastIndex(nameIn);
		if (before !== -1 && nameIn(joined[before]!) === nameIn(part) && isStreet(street(part), parts.slice(i + 1)))
			joined[before] = withoutPostcode(`${joined[before]} ${part}`);
		else joined.push(part);
	});
	return joined;
}
// No town has a digit in its name, but other countries' postcodes, and the first half of a UK one, do.
const town = (part: string) => tidy(withoutPostcode(part).replace(/\S*\d\S*/g, ' '));

/** "Orchard Way, Sampleton", or null when there's nothing left to show. */
export function streetAndTown(formatted: string | null): string | null {
	const given = (formatted ?? '')
		.split(/[,\n]/)
		.map((part) => part.trim())
		.filter(Boolean);
	let parts = joinRepeats(given, (name) => ROAD.test(name));
	const last = parts.at(-1);
	// The country is always last. With only two parts, the last is as likely to be the town.
	if (last !== undefined && (COUNTRY.test(last) || (parts.length > 2 && !/\d/.test(last)))) parts.pop();
	if (parts.length === 0) return null;
	// Any other name could be a town's, the same as its street's, unless there's another town after it.
	parts = joinRepeats(parts, (_, after) => after.some(town));

	// The town is beside the postcode, so a county after it is left out. Without one, it's last.
	const coded = parts.findLastIndex((part, i) => i > 0 && withoutPostcode(part) !== tidy(part));
	let at = coded === -1 ? parts.length - 1 : coded;
	while (at > 0 && !town(parts[at]!)) at--;
	// A postcode on its own, with only the street before it, comes before the town.
	if (at === 0 && coded !== -1 && coded + 1 < parts.length) at = coded + 1;
	const before = parts.slice(0, at);
	// The street is the part with the house number, or the one beside a number on its own. Without one, it's beside the
	// town, after any house name.
	const numbered = before.findIndex((part) => street(part) !== tidy(part));
	const streets = (
		numbered === -1 ? before.slice(-1) : [...before.slice(numbered), ...before.slice(0, numbered).reverse()]
	).map(street);
	const found = [streets.find(Boolean), at === 0 ? street(parts[0]!) : town(parts[at]!)].filter(Boolean);
	return found.length > 0 ? found.join(', ') : null;
}
