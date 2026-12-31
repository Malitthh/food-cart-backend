const ITEMS_PER_PLACE = 125;
export const MAX_ITEMS = 500;
/** For one product. A home never needs more, and a typing mistake is caught early. */
export const maxPerLine = (buyer) => (buyer?.role === 'restaurant' ? MAX_ITEMS : 50);
export const PLACES_PER_WINDOW = 8;

export const VEHICLE_TYPES = Object.freeze(['bike', 'van', 'lorry']);
export const PLACES_IN = Object.freeze({ bike: 3, van: 8, lorry: 16 });

export const itemsIn = (lines) => lines.reduce((sum, { quantity }) => sum + quantity, 0);

/** A restaurant order needs the room of up to four small ones. */
export const placesFor = (lines) => Math.ceil(itemsIn(lines) / ITEMS_PER_PLACE);
