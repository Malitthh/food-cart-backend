import { DRIVER_KM } from './applications.js';
import { roadKm, wayKm } from './route.js';
import { LIGHT_RIDES, PLACES_IN, itemsIn } from './space.js';

// Who can bring what. On foot only a little and only around the corner, and with an engine much more.

/** @param {string} ride @param {{ places: number, items: { quantity: number }[] }[]} orders all at once */
export function hasRoom(ride, orders) {
  const light = LIGHT_RIDES[ride];
  if (light) return orders.reduce((sum, { items }) => sum + itemsIn(items), 0) <= light.items;
  return orders.reduce((sum, { places }) => sum + places, 0) <= PLACES_IN[ride];
}

/** Can this person be at the store in a sensible time? @param {{ ride: string, base: object }} driver */
export function isNearStore({ ride, base }, warehouse) {
  const light = LIGHT_RIDES[ride];
  return light ? wayKm(base, warehouse) <= light.km : roadKm([base, warehouse]) <= DRIVER_KM;
}

/** An engine reaches every door that the shop delivers to. Nobody has to walk further than the limit. */
export function reaches(ride, warehouse, address) {
  const light = LIGHT_RIDES[ride];
  return !light || wayKm(warehouse, address) <= light.km;
}

/** Everything together, for one order. */
export const canBring = (driver, warehouse, order) =>
  isNearStore(driver, warehouse) &&
  reaches(driver.ride, warehouse, order.address) &&
  hasRoom(driver.ride, [order]);
