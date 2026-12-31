import { conflict, invalidField, notFound } from '../errors.js';
import { ON_THE_MOVE, OPEN_STATES } from '../rules/order-states.js';
import { LONGEST_KM, nearestFirst } from '../rules/route.js';
import { isDuplicate } from '../store/types.js';
import { locate } from './locate.js';

const FIELDS = Object.freeze({ name: 'town', postalCode: 'postalCode', pin: 'pin' });
const HOME = Object.freeze({ name: 'city', postalCode: 'postalCode', pin: 'pin' });

/** What other rows keep of a warehouse. */
export const toPlace = ({ _id, id = _id, name, town }) => ({ id: String(id), name, town });

/** The buildings in the cities. Homes are served from the nearest one that is open. */
export function createWarehouseService({ store, shelves }) {
  const list = (filter) => store.warehouses.find(filter, { sort: { name: 1 } });

  async function get(id) {
    const warehouse = await store.warehouses.findOne({ _id: id });
    if (!warehouse) throw notFound('The warehouse');
    return warehouse;
  }

  async function refuseSameName(work) {
    try {
      return await work();
    } catch (error) {
      if (isDuplicate(error)) throw conflict('There is already a warehouse with this name.');
      throw error;
    }
  }

  async function refuseLast(tx, id) {
    // Like the last admin in users.js: one shared row, so two people closing the last two clash.
    await tx.counters.update({ _id: 'warehouses' }, { $inc: { value: 1 } });
    const others = await tx.warehouses.count({ active: true, _id: { $ne: id } });
    if (others === 0) throw invalidField('active', 'This is the last open warehouse');
  }

  async function watch(warehouse) {
    const { _id: warehouseId } = warehouse;
    const [rows, low, orders, coming, leaving] = await Promise.all([
      store.shelves.find({ warehouseId }),
      shelves.countLow({ warehouseId }),
      store.orders.count({ 'warehouse.id': warehouseId, status: { $in: OPEN_STATES } }),
      store.transfers.count({ 'to.id': warehouseId, status: { $in: ON_THE_MOVE } }),
      store.transfers.count({ 'from.id': warehouseId, status: { $in: ON_THE_MOVE } }),
    ]);
    return {
      ...warehouse,
      products: rows.length,
      units: rows.reduce((sum, { quantity }) => sum + quantity, 0),
      low,
      empty: rows.filter(({ quantity }) => quantity === 0).length,
      orders,
      coming,
      leaving,
    };
  }

  return {
    get,
    listOpen: () => list({ active: true }),

    /** The nearest one to a suburb. `delivers` is false when even that is too far away. */
    async nearest({ city, postalCode }) {
      const home = locate({ name: city, postalCode }, HOME);
      const [warehouse] = nearestFirst(await list({ active: true }), home);
      if (!warehouse) throw notFound('A warehouse');
      return { warehouse, km: warehouse.km, delivers: warehouse.km <= LONGEST_KM };
    },

    /** For the people who watch the stock: one line for each building. */
    watchAll: async () => Promise.all((await list({})).map(watch)),

    create({ town, postalCode, pin, ...input }) {
      const { name, lat, lng } = locate({ name: town, postalCode, pin }, FIELDS);
      const warehouse = { ...input, town: name, postalCode, lat, lng, active: true };
      return refuseSameName(() => store.warehouses.insert(warehouse));
    },

    async edit(id, changes) {
      await get(id);
      return refuseSameName(() =>
        store.transaction(async (tx) => {
          if (changes.active === false) await refuseLast(tx, id);
          return tx.warehouses.update({ _id: id }, { $set: changes });
        }),
      );
    },
  };
}
