// Where the car is (AB#222), as the Car page is told it and says it. It's kept apart from the rest of the car's reading,
// as only the Car page may show it.

/** The size of the map's images on the page, above the words: board B of design/mockups/energy/car-page.html. */
export const MAP_WIDTH = 560;
export const MAP_HEIGHT = 392;

export type CarMap =
	/** Sample data's drawing of a made-up place. */
	| { kind: 'drawn' }
	/** OpenStreetMap's images from the Hub's own copy, placed so the car is in the middle. The key says nothing of where. */
	| { kind: 'images'; key: string; images: { src: string; left: number; top: number }[] };

/** Whether the Hub has the map's images: `waiting` while it fetches them, and `failed` when it can't, or the map's gone. */
export type CarMapState = 'ready' | 'waiting' | 'failed';

/** Parked there now, being driven since, or there when Škoda last said. */
export type CarSeen = 'parked' | 'moving' | 'last-seen';

export type CarPlace =
	/** Škoda has never said where it is. */
	| { kind: 'unknown'; moving: boolean }
	/** Never with a position or address. */
	| { kind: 'home'; seen: CarSeen }
	| {
			kind: 'away';
			seen: CarSeen;
			/** The street and town, without the house number or postcode, or null when Škoda gave none. */
			address: string | null;
			/** Null when its images can't be fetched. */
			map: CarMap | null;
	  };

/** The words under the map: "Parked · Orchard Way, Sampleton", with the first part in bold. */
export function placeText(place: CarPlace): { bold: string; rest: string | null } {
	if (place.kind === 'unknown') return { bold: place.moving ? 'On the move' : 'Where it is isn’t known', rest: null };
	const home = place.kind === 'home';
	if (place.seen === 'moving') return { bold: 'On the move', rest: home ? 'last parked at home' : 'last parked here' };
	if (place.seen === 'last-seen') return { bold: 'Last seen', rest: home ? 'at home' : place.address };
	return home ? { bold: 'At home', rest: null } : { bold: 'Parked', rest: place.address };
}
