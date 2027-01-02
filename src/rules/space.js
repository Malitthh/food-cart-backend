const ITEMS_PER_PLACE = 125;
export const MAX_ITEMS = 500;
/** For one product. A home never needs more, and only a business with its number saved buys in bulk. */
export const maxPerLine = (buyer) => (buyer?.role === 'restaurant' && buyer.business ? MAX_ITEMS : 50);
/** The shop counts no further. With real numbers, anybody could add up our sales day by day. */
export const SHOWN_STOCK = 10;
/**
 * Packs of one product in one truck, from a farm or from another warehouse. It is what four of the largest
 * restaurant orders take, and it stops a typing mistake such as 40000 for 40.
 */
export const MAX_PER_DELIVERY = 4 * MAX_ITEMS;
/** For each warehouse. One full lorry and a bike can leave at the same time. */
export const PLACES_PER_WINDOW = 20;

export const VEHICLE_TYPES = Object.freeze(['bike', 'van', 'lorry']);
export const PLACES_IN = Object.freeze({ bike: 3, van: 8, lorry: 16 });

/** How somebody brings an order. A neighbour of a store needs no vehicle at all. */
export const RIDES = Object.freeze(['foot', 'bicycle', ...VEHICLE_TYPES]);
export const needsPlate = (ride) => VEHICLE_TYPES.includes(ride);
/** What one person can carry without an engine, and how far from the store the door may be. Sample values. */
export const LIGHT_RIDES = Object.freeze({
  foot: Object.freeze({ items: 12, km: 1.5 }),
  bicycle: Object.freeze({ items: 20, km: 5 }),
});

/** An order needs one place or more, so no run has more orders than this. */
export const MAX_PLACES = PLACES_IN.lorry;

export const itemsIn = (lines) => lines.reduce((sum, { quantity }) => sum + quantity, 0);

/** A restaurant order needs the room of up to four small ones. */
export const placesFor = (lines) => Math.ceil(itemsIn(lines) / ITEMS_PER_PLACE);
