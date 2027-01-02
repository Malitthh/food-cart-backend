import { conflict, notFound } from '../errors.js';
import { dayOf } from '../rules/days.js';
import { ON_THE_MOVE } from '../rules/order-states.js';
import { MAX_STOCK, isOffer } from '../rules/products.js';
import { isDuplicate } from '../store/types.js';
import { contains, findPage } from './lists.js';
import { buildingFor, refuseForeign } from './reach.js';

const LOW = Object.freeze({ $expr: { $lte: ['$quantity', '$lowStockAt'] } });
const STATES = Object.freeze({ low: LOW, empty: { quantity: 0 } });
/** Goods that are on their way to a shelf. What a customer waits for is not among them. */
const COMING = Object.freeze({ status: { $in: ON_THE_MOVE }, order: null });

/**
 * What lies in which warehouse. `take` and `put` are the only two ways to change it,
 * and both keep `stock` on the product equal to the sum of its shelves.
 */
export function createShelfService({ store, notices, clock }) {
  /** Outside a transaction: makes the rows that people will compete for. */
  async function ensure(warehouseId, productIds) {
    for (const productId of productIds) {
      if (await store.shelves.findOne({ productId, warehouseId })) continue;
      const product = await store.products.findOne({ _id: productId });
      if (!product) throw notFound('The product');
      if (isOffer(product)) throw conflict('The farm has not accepted this product.');
      const { farmId, lowStockAt } = product;
      await store.shelves
        .insert({ productId, warehouseId, farmId, lowStockAt, quantity: 0 })
        .catch((error) => {
          if (!isDuplicate(error)) throw error;
        });
    }
  }

  /** Check and change are one step. Reading first and saving later would sell the last item twice. */
  async function take(tx, warehouseId, { productId, quantity }) {
    const enough = { productId, warehouseId, quantity: { $gte: quantity } };
    const shelf = await tx.shelves.update(enough, { $inc: { quantity: -quantity } });
    if (shelf) await tx.products.update({ _id: productId }, { $inc: { stock: -quantity } });
    return shelf;
  }

  async function put(tx, warehouseId, { productId, quantity }) {
    const shelf = await tx.shelves.update({ productId, warehouseId }, { $inc: { quantity } });
    const product = await tx.products.update({ _id: productId }, { $inc: { stock: quantity } });
    // A bug, not a mistake of a person. Loud is better than goods that disappear.
    if (!shelf || !product) throw new Error(`No shelf for product ${productId} in ${warehouseId}`);
    return shelf;
  }

  /** @returns {Promise<(warehouseId: any, productId: any) => number>} */
  async function read(productIds, source = store) {
    const shelves = await source.shelves.find({ productId: { $in: productIds } });
    const key = (warehouseId, productId) => `${warehouseId} ${productId}`;
    const found = new Map(shelves.map((row) => [key(row.warehouseId, row.productId), row.quantity]));
    return (warehouseId, productId) => found.get(key(warehouseId, productId)) ?? 0;
  }

  async function comingTo(rows) {
    const open = await store.transfers.find({
      ...COMING,
      'to.id': { $in: rows.map(({ warehouseId }) => warehouseId) },
    });
    return ({ warehouseId, productId }) =>
      open
        .filter(({ to }) => String(to.id) === String(warehouseId))
        .flatMap(({ items }) => items)
        .filter((item) => String(item.productId) === String(productId))
        .reduce((sum, { quantity }) => sum + quantity, 0);
  }

  async function describe(rows) {
    const [products, warehouses, coming] = await Promise.all([
      store.products.find({ _id: { $in: rows.map(({ productId }) => productId) } }),
      store.warehouses.find(),
      comingTo(rows),
    ]);
    const byId = new Map([...products, ...warehouses].map((row) => [String(row._id), row]));
    return rows.map((row) => ({
      ...row,
      product: byId.get(String(row.productId)),
      warehouse: byId.get(String(row.warehouseId)),
      coming: coming(row),
    }));
  }

  /** The emptiest shelves first, because those need somebody. @param {object} scope such as one farm */
  async function list({ q, warehouseId, state, ...paging }, scope = {}) {
    const named = q && (await store.products.find({ ...scope, name: contains(q) }));
    const filter = {
      ...scope,
      ...(named && { productId: { $in: named.map(({ _id }) => _id) } }),
      ...(warehouseId && { warehouseId }),
      ...STATES[state],
    };
    const found = await findPage(store.shelves, filter, { ...paging, sort: { quantity: 1 } });
    return { ...found, rows: await describe(found.rows) };
  }

  return {
    ensure,
    take,
    put,
    read,

    /** For stores and the admin. */
    listFor(user, query) {
      return list({ ...query, warehouseId: buildingFor(user, query.warehouseId) });
    },
    list,

    /** Part of an edit: the shelves follow the number that the farmer chose. */
    async watchFrom(tx, productId, lowStockAt) {
      for (const { _id } of await tx.shelves.find({ productId })) {
        await tx.shelves.update({ _id }, { $set: { lowStockAt } });
      }
    },

    countLow: (scope = {}) => store.shelves.count({ ...scope, ...LOW }),

    /** A store asks the farm to bring more. Once a day is enough: the farm plans its own trips. */
    async ask(user, productId, { warehouseId }) {
      refuseForeign(user, warehouseId, 'The store');
      if (!(await store.warehouses.findOne({ _id: warehouseId }))) throw notFound('The store');
      await ensure(warehouseId, [productId]);
      const asked = await store.transaction(async (tx) => {
        const { _id, askedAt, farmId } = await tx.shelves.findOne({ productId, warehouseId });
        if (askedAt && dayOf(askedAt) === dayOf(clock())) {
          throw conflict('The farm was asked today. Give it a day to answer.');
        }
        await notices.tell(tx, [farmId], 'goods-asked', { _id: productId });
        return tx.shelves.update({ _id }, { $set: { askedAt: clock() } });
      });
      return (await describe([asked]))[0];
    },

    /** Somebody counted, or something broke. Every change by hand keeps who did it and why. */
    async correct(user, productId, { warehouseId, change, reason }) {
      refuseForeign(user, warehouseId, 'The store');
      if (!(await store.warehouses.findOne({ _id: warehouseId }))) throw notFound('The store');
      await ensure(warehouseId, [productId]);
      const changed = await store.transaction(async (tx) => {
        const line = { productId, quantity: Math.abs(change) };
        const shelf = await (change < 0 ? take : put)(tx, warehouseId, line);
        if (!shelf || shelf.quantity > MAX_STOCK) {
          throw conflict(`After a change the stock must be from 0 to ${MAX_STOCK}.`);
        }
        await tx.stockChanges.insert({
          productId,
          warehouseId,
          change,
          reason,
          stockAfter: shelf.quantity,
          by: user._id,
          at: clock(),
        });
        return shelf;
      });
      return (await describe([changed]))[0];
    },
  };
}
