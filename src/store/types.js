/**
 * What a service may ask of the database. Both stores speak the MongoDB query language,
 * so a service is written once and runs on either.
 *
 * @typedef {object} Collection
 * @property {(filter?: object, options?: { sort?: object, skip?: number, limit?: number }) => Promise<any[]>} find
 * @property {(filter: object) => Promise<any | null>} findOne
 * @property {(filter?: object) => Promise<number>} count
 * @property {(data: object) => Promise<any>} insert
 * @property {(filter: object, update: object) => Promise<any | null>} update changes the first match, answers it new
 * @property {(filter: object) => Promise<any | null>} remove
 * @property {(pipeline: object[]) => Promise<any[]>} aggregate
 *
 * @typedef {'users'|'sessions'|'farms'|'warehouses'|'products'|'shelves'|'transfers'
 *   |'stockChanges'|'vehicles'|'orders'|'runs'|'earnings'|'payouts'
 *   |'reviews'|'deliverySlots'|'counters'|'photos'|'photoFiles'
 *   |'applications'|'applicationFiles'|'notices'|'ratings'} Name
 * @typedef {Record<Name, Collection>} Collections
 *
 * @typedef {Collections & {
 *   transaction: <T>(work: (tx: Collections) => Promise<T>) => Promise<T>,
 *   ping: () => Promise<void>,
 *   close: () => Promise<void>,
 * }} Store
 */

const DUPLICATE_KEY = 11000;

/** True when a unique field already has this value. @param {any} error */
export const isDuplicate = (error) => error?.code === DUPLICATE_KEY;

export function duplicateKeyError(fields) {
  return Object.assign(new Error(`Duplicate value for ${fields.join(', ')}`), { code: DUPLICATE_KEY });
}

/** The rows that people compete for when one must stay: an admin, a warehouse. @param {Store} store */
export async function prepareStore(store) {
  for (const _id of ['admins', 'warehouses']) {
    if (await store.counters.findOne({ _id })) continue;
    await store.counters.insert({ _id, value: 0 }).catch((error) => {
      if (!isDuplicate(error)) throw error;
    });
  }
}
