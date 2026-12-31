import { createHash } from 'node:crypto';
import { AppError, conflict, notFound } from '../errors.js';
import { totalsFor } from '../rules/money.js';
import { canMove } from '../rules/order-states.js';
import { isDuplicate } from '../store/types.js';
import { contains, findPage } from './lists.js';

const NEWEST_FIRST = Object.freeze({ createdAt: -1 });
const formatNumber = (value) => `FC-${String(value).padStart(6, '0')}`;
const fingerprint = (request) => createHash('sha256').update(JSON.stringify(request)).digest('hex');
const by = (user) => ({ name: user.name, role: user.role });

/** A copy of the product as it is now. Later price changes must not touch old orders. */
const toLine = (product, quantity) => ({
  productId: product._id,
  name: product.name,
  unit: product.unit,
  image: product.image,
  category: product.category,
  priceCents: product.priceCents,
  costCents: product.costCents,
  quantity,
  lineCents: product.priceCents * quantity,
});

/** Buying, and the life of an order. Inside a transaction every step waits for the one before: MongoDB needs that. */
export function createOrderService({ store, delivery, clock }) {
  async function shopProducts(source, items) {
    const wanted = { _id: { $in: items.map((item) => item.productId) }, status: 'approved' };
    const products = await source.products.find(wanted);
    return new Map(products.map((product) => [String(product._id), product]));
  }

  function problemWith(product, productId) {
    if (!product) return { productId, name: 'This product', code: 'NOT_FOR_SALE', available: 0 };
    return { productId, name: product.name, code: 'OUT_OF_STOCK', available: product.stock };
  }

  /** Takes every line out of stock, or throws with the full list of what is missing. */
  async function takeStock(tx, items) {
    const lines = [];
    for (const { productId, quantity } of items) {
      // Check and change are one step. Reading first and saving later would sell the last item twice.
      const product = await tx.products.update(
        { _id: productId, status: 'approved', stock: { $gte: quantity } },
        { $inc: { stock: -quantity, sold: quantity } },
      );
      if (product) lines.push(toLine(product, quantity));
    }
    if (lines.length === items.length) return lines;

    const taken = new Set(lines.map((line) => String(line.productId)));
    const missing = items.filter((item) => !taken.has(item.productId));
    const products = await shopProducts(tx, missing);
    throw new AppError('OUT_OF_STOCK', 'Some products are not available in this quantity.', {
      items: missing.map(({ productId }) => {
        const { name, available } = problemWith(products.get(productId), productId);
        return { productId, name, available };
      }),
    });
  }

  function sameRequest(order, requestHash) {
    if (order.requestHash === requestHash) return order;
    throw conflict('This order was already sent with a different basket, address or delivery time.');
  }

  /** @returns {Promise<{ order: any, created: boolean }>} */
  async function checkout(user, { items, address, delivery: time }, idempotencyKey) {
    const requestHash = fingerprint({ items, address, delivery: time });
    const earlier = { 'customer.id': user._id, idempotencyKey };
    const existing = await store.orders.findOne(earlier);
    if (existing) return { order: sameRequest(existing, requestHash), created: false };

    await delivery.prepare(time);
    // Outside the transaction, so buyers do not queue for it. A failed checkout leaves a gap, which is harmless.
    const counter = await store.counters.update({ _id: 'orders' }, { $inc: { value: 1 } });
    const now = clock();
    try {
      return await store.transaction(async (tx) => {
        const repeated = await tx.orders.findOne(earlier);
        if (repeated) return { order: sameRequest(repeated, requestHash), created: false };
        const lines = await takeStock(tx, items);
        await delivery.take(tx, time);
        const order = await tx.orders.insert({
          number: formatNumber(counter.value),
          customer: { id: user._id, name: user.name, email: user.email },
          items: lines,
          ...totalsFor(lines),
          address,
          delivery: time,
          status: 'pending',
          vehicle: null,
          history: [{ status: 'pending', at: now, by: by(user) }],
          idempotencyKey,
          requestHash,
          createdAt: now,
        });
        return { order, created: true };
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      return { order: sameRequest(await store.orders.findOne(earlier), requestHash), created: false };
    }
  }

  async function move(tx, order, status, user, changes = {}) {
    const moved = await tx.orders.update(
      { _id: order._id, status: order.status },
      { $set: { status, ...changes }, $push: { history: { status, at: clock(), by: by(user) } } },
    );
    if (!moved) throw conflict('Somebody else changed this order a moment ago. Load it again.');
    return moved;
  }

  async function cancel(tx, order, user) {
    const cancelled = await move(tx, order, 'cancelled', user);
    for (const { productId, quantity } of order.items) {
      await tx.products.update({ _id: productId }, { $inc: { stock: quantity, sold: -quantity } });
    }
    await delivery.giveBack(tx, order.delivery);
    return cancelled;
  }

  async function ship(tx, order, user, vehicleId) {
    const vehicle = await tx.vehicles.update(
      { _id: vehicleId, status: 'free' },
      { $set: { status: 'on-delivery' } },
    );
    if (!vehicle) {
      if (await tx.vehicles.findOne({ _id: vehicleId })) throw conflict('This vehicle is not free.');
      throw notFound('The vehicle');
    }
    return move(tx, order, 'shipped', user, { vehicle: { id: vehicle._id, plate: vehicle.plate } });
  }

  async function deliver(tx, order, user) {
    await tx.vehicles.update({ _id: order.vehicle.id, status: 'on-delivery' }, { $set: { status: 'free' } });
    return move(tx, order, 'delivered', user);
  }

  const get = async (source, filter) => {
    const order = await source.orders.findOne(filter);
    if (!order) throw notFound('The order');
    return order;
  };
  const list = (filter, paging) => findPage(store.orders, filter, { ...paging, sort: NEWEST_FIRST });

  return {
    checkout,

    /** The same numbers as checkout, without buying. */
    async quote({ items }) {
      const products = await shopProducts(store, items);
      const problems = items
        .filter(({ productId, quantity }) => !(products.get(productId)?.stock >= quantity))
        .map(({ productId }) => problemWith(products.get(productId), productId));
      const lines = items
        .filter(({ productId }) => products.has(productId))
        .map(({ productId, quantity }) => toLine(products.get(productId), quantity));
      return { items: lines, ...totalsFor(lines), problems };
    },

    listOwn: (user, paging) => list({ 'customer.id': user._id }, paging),
    // Somebody else's order looks the same as one that does not exist.
    getOwn: (user, id) => get(store, { _id: id, 'customer.id': user._id }),

    cancelOwn: (user, id) =>
      store.transaction(async (tx) => {
        const order = await get(tx, { _id: id, 'customer.id': user._id });
        if (order.status !== 'pending')
          throw conflict('This order can no longer be cancelled. Please call us.');
        return cancel(tx, order, user);
      }),

    listAll({ q, status, day, ...paging }) {
      const text = q && contains(q);
      const found = text && {
        $or: [{ number: text }, { 'customer.name': text }, { 'customer.email': text }],
      };
      return list({ ...found, ...(status && { status }), ...(day && { 'delivery.day': day }) }, paging);
    },
    getAny: (id) => get(store, { _id: id }),

    changeStatus: (user, id, { status, vehicleId }) =>
      store.transaction(async (tx) => {
        const order = await get(tx, { _id: id });
        if (!canMove(order.status, status)) {
          throw conflict(`An order that is ${order.status} cannot become ${status}.`);
        }
        if (status === 'cancelled') return cancel(tx, order, user);
        if (status === 'shipped') return ship(tx, order, user, vehicleId);
        if (status === 'delivered') return deliver(tx, order, user);
        return move(tx, order, status, user);
      }),
  };
}
