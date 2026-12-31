import { LONGEST_KM, nearestFirst, roadKm } from './route.js';

/**
 * The ways to bring a basket to a home. `near` is the normal one. Only when the nearest warehouse lacks something
 * there are others: all from the `next` one, or first a `transfer` of what is missing to the nearest.
 *
 * @typedef {{ id: string, name: string, town: string, lat: number, lng: number }} Warehouse
 * @typedef {{ productId: string, quantity: number }} Item
 * @typedef {{ kind: 'near' | 'next' | 'transfer', warehouse: Warehouse & { km: number }, from: Warehouse | null,
 *   km: number, transferKm: number | null }} Way
 */

export const WAY_KINDS = Object.freeze(['near', 'next', 'transfer']);

const KM_PER_NIGHT = 150;
/** A truck leaves in the evening. On a longer route the goods change trucks, and that takes a second night. */
export const nightsFor = (transferKm) =>
  transferKm === null ? 0 : Math.max(1, Math.ceil(transferKm / KM_PER_NIGHT));

/** What each line still needs when one warehouse gives all it has. */
const lacking = (items, warehouseId, stockOf) =>
  items
    .map(({ productId, quantity }) => ({
      productId,
      quantity: quantity - Math.min(quantity, stockOf(warehouseId, productId)),
    }))
    .filter(({ quantity }) => quantity > 0);

/**
 * @param {Item[]} items @param {Warehouse[]} warehouses @param {{ lat: number, lng: number }} home
 * @param {(warehouseId: string, productId: string) => number} stockOf
 * @returns {{ nearest: (Warehouse & { km: number }) | null, missing: Item[], ways: Way[] }}
 */
export function findWays(items, warehouses, home, stockOf) {
  const [nearest, ...others] = nearestFirst(warehouses, home);
  if (!nearest || nearest.km > LONGEST_KM) return { nearest: null, missing: [], ways: [] };

  const missing = lacking(items, nearest.id, stockOf);
  const way = (kind, warehouse, from = null) => ({
    kind,
    warehouse,
    from,
    km: warehouse.km,
    transferKm: from && roadKm([from, warehouse]),
  });
  if (missing.length === 0) return { nearest, missing, ways: [way('near', nearest)] };

  const has = (list) => (warehouse) => lacking(list, warehouse.id, stockOf).length === 0;
  const next = others.find((warehouse) => warehouse.km <= LONGEST_KM && has(items)(warehouse));
  const source = nearestFirst(others, nearest).find(has(missing));
  const ways = [next && way('next', next), source && way('transfer', nearest, source)];
  return { nearest, missing, ways: ways.filter(Boolean) };
}
