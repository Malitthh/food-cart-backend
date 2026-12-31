import { conflict, invalidField, notFound } from '../errors.js';
import { newCode } from '../rules/codes.js';
import { MAX_DAYS_AHEAD, addDays, dayOf } from '../rules/days.js';
import { roadKm } from '../rules/route.js';
import { nightsFor } from '../rules/ways.js';
import { findPage } from './lists.js';
import { toPlace } from './warehouses.js';

const NEWEST_FIRST = Object.freeze({ createdAt: -1 });

/** Goods on the move: from a farm to a warehouse, or from one warehouse to another. */
export function createTransferService({ store, shelves, warehouses, clock }) {
  async function get(source, id, scope = {}) {
    const transfer = await source.transfers.findOne({ _id: id, ...scope });
    if (!transfer) throw notFound('The transfer');
    return transfer;
  }

  /** The old status is part of the search, so of two people who press the button only one is first. */
  async function move(tx, transfer, from, changes) {
    const moved = await tx.transfers.update({ _id: transfer._id, status: from }, { $set: changes });
    if (!moved) throw conflict(`This transfer is ${transfer.status}. Load it again.`);
    return moved;
  }

  /** Names and units are copied, so an old list stays readable. */
  async function describe(items, scope = {}) {
    const wanted = { _id: { $in: items.map(({ productId }) => productId) }, status: 'approved', ...scope };
    const products = new Map((await store.products.find(wanted)).map((row) => [String(row._id), row]));
    if (products.size < items.length) throw invalidField('items', 'Choose only products that are for sale');
    return items.map(({ productId, quantity }) => {
      const { _id, name, unit } = products.get(productId);
      return { productId: _id, name, unit, quantity };
    });
  }

  async function takeAll(tx, from, items) {
    for (const item of items) {
      if (await shelves.take(tx, from.id, item)) continue;
      throw conflict(`${from.name} does not have ${item.quantity} of ${item.name}.`);
    }
  }

  async function putAll(tx, warehouseId, items) {
    for (const item of items) await shelves.put(tx, warehouseId, item);
  }

  const toRow = ({ from, to, km, day, items, status, order = null }) => ({
    number: newCode('TR'),
    from,
    to,
    km,
    day,
    items,
    status,
    order,
    createdAt: clock(),
  });

  /** Writes down what is missing at the end, so nobody wonders where it went. */
  async function writeLoss(tx, user, transfer, { productId, quantity, received }) {
    if (received === quantity) return;
    const shelf = await tx.shelves.findOne({ productId, warehouseId: transfer.to.id });
    await tx.stockChanges.insert({
      productId,
      warehouseId: transfer.to.id,
      change: received - quantity,
      reason: `${transfer.number}: ${received} of ${quantity} arrived`,
      stockAfter: shelf.quantity,
      by: user._id,
      at: clock(),
    });
  }

  function counted(transfer, counts) {
    const found = new Map(counts.map(({ productId, quantity }) => [productId, quantity]));
    const same = found.size === transfer.items.length;
    if (!same || transfer.items.some(({ productId }) => !found.has(String(productId)))) {
      throw invalidField('items', 'Count every product of this transfer');
    }
    return transfer.items.map((item) => {
      const received = found.get(String(item.productId));
      if (received > item.quantity) {
        throw invalidField('items', `Only ${item.quantity} of ${item.name} were sent`);
      }
      return { ...item, received };
    });
  }

  return {
    list({ warehouseId, status, kind, ...paging }, scope = {}) {
      const place = warehouseId && { $or: [{ 'to.id': warehouseId }, { 'from.id': warehouseId }] };
      const filter = { ...scope, ...place, ...(status && { status }), ...(kind && { 'from.kind': kind }) };
      return findPage(store.transfers, filter, { ...paging, sort: NEWEST_FIRST });
    },

    /** A farmer brings goods. They count as stock only when staff have counted them. */
    async announce(user, { warehouseId, day, items }) {
      const farm = await store.farms.findOne({ _id: user._id });
      if (!farm) throw conflict('Tell us about your farm first.');
      const today = dayOf(clock());
      if (day < today || day > addDays(today, MAX_DAYS_AHEAD)) {
        throw invalidField('day', `Choose today or a day in the next ${MAX_DAYS_AHEAD} days`);
      }
      const warehouse = await warehouses.get(warehouseId);
      if (!warehouse.active) throw conflict('This warehouse is closed. Choose another one.');
      const lines = await describe(items, { farmId: user._id });
      return store.transfers.insert(
        toRow({
          from: { kind: 'farm', ...toPlace(farm) },
          to: toPlace(warehouse),
          km: roadKm([farm, warehouse]),
          day,
          items: lines,
          status: 'on-the-way',
        }),
      );
    },

    /** Staff move stock. It leaves the shelf now, so nobody sells it while the truck is loaded. */
    async plan({ fromId, toId, items }) {
      if (fromId === toId) throw invalidField('toId', 'Choose another warehouse');
      const [from, to] = [await warehouses.get(fromId), await warehouses.get(toId)];
      if (!to.active) throw conflict('This warehouse is closed. Choose another one.');
      const lines = await describe(items);
      const km = roadKm([from, to]);
      return store.transaction(async (tx) => {
        await takeAll(tx, toPlace(from), lines);
        return tx.transfers.insert(
          toRow({
            from: { kind: 'warehouse', ...toPlace(from) },
            to: toPlace(to),
            km,
            day: addDays(dayOf(clock()), nightsFor(km)),
            items: lines,
            status: 'planned',
          }),
        );
      });
    },

    /** Part of a checkout, whose transaction has already taken the goods. */
    planForOrder: (tx, { way, day, items, order }) =>
      tx.transfers.insert(
        toRow({
          from: { kind: 'warehouse', ...toPlace(way.from) },
          to: toPlace(way.warehouse),
          km: way.transferKm,
          day,
          items,
          status: 'planned',
          order: { id: order._id, number: order.number },
        }),
      ),

    async send(id) {
      return move(store, await get(store, id), 'planned', { status: 'on-the-way' });
    },

    async receive(user, id, { items }) {
      const known = await get(store, id);
      const lines = counted(known, items);
      const ids = lines.map(({ productId }) => productId);
      await shelves.ensure(known.to.id, ids);
      return store.transaction(async (tx) => {
        const transfer = await get(tx, id);
        const received = await move(tx, transfer, 'on-the-way', { status: 'received', items: lines });
        if (transfer.order) {
          if (lines.some(({ quantity, received: count }) => count < quantity)) {
            throw conflict(`A customer waits for all of it. Cancel ${transfer.order.number} first.`);
          }
          await tx.orders.update({ _id: transfer.order.id }, { $set: { arrived: true } });
          return received;
        }
        for (const line of lines) {
          if (line.received > 0) {
            await shelves.put(tx, transfer.to.id, { ...line, quantity: line.received });
          }
          await writeLoss(tx, user, transfer, line);
        }
        return received;
      });
    },

    cancelOwn: async (user, id) =>
      move(store, await get(store, id, { 'from.id': user._id }), 'on-the-way', { status: 'cancelled' }),

    cancel: (id) =>
      store.transaction(async (tx) => {
        const transfer = await get(tx, id);
        if (transfer.order)
          throw conflict(`A customer waits for it. Cancel ${transfer.order.number} instead.`);
        const cancelled = await move(tx, transfer, 'planned', { status: 'cancelled' });
        await putAll(tx, transfer.from.id, transfer.items);
        return cancelled;
      }),

    /**
     * The customer changed their mind. Not sent: back to where it was. On the road: it arrives as normal stock.
     * Already here: the order gives it to the shelf with everything else.
     * @returns {Promise<Map<string, number>>} what the order must not put on the shelf itself
     */
    async release(tx, order) {
      const transfer = await tx.transfers.findOne({ 'order.id': order._id });
      if (!transfer || transfer.status === 'received') return new Map();
      if (transfer.status === 'planned') {
        await move(tx, transfer, 'planned', { status: 'cancelled' });
        await putAll(tx, transfer.from.id, transfer.items);
      }
      if (transfer.status === 'on-the-way') await move(tx, transfer, 'on-the-way', { order: null });
      return new Map(transfer.items.map(({ productId, quantity }) => [String(productId), quantity]));
    },
  };
}
