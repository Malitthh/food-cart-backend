import { createHash } from 'node:crypto';
import { AppError, conflict, notFound } from '../errors.js';
import { newCode } from '../rules/codes.js';
import { dayOf } from '../rules/days.js';
import { DELIVERY, driverFor, freeFrom, totalsFor } from '../rules/money.js';
import { canMove } from '../rules/order-states.js';
import { placesFor } from '../rules/space.js';
import { supplyDay } from '../rules/ways.js';
import { isDuplicate } from '../store/types.js';
import { checkQuantities, readBasket, splitItems, wayChanged } from './basket.js';
import { withPhotos } from './line-photos.js';
import { contains, findPage } from './lists.js';
import { locateAddress, locateHome } from './locate.js';
import { plusOf } from './memberships.js';
import { findMeals } from './menus.js';
import { buildingFor, ownBuilding, refuseForeign } from './reach.js';

const NEWEST_FIRST = Object.freeze({ createdAt: -1 });
const WAITING_FOR_RUN = Object.freeze({ status: 'processing', runId: null, arrived: true });
/** Without the total: a repeat after a lost answer may see a new one, and it is still the same order. */
const fingerprint = ({ expectedCents: _seen, ...request }) =>
  createHash('sha256').update(JSON.stringify(request)).digest('hex');
const TOLD = Object.freeze({
  processing: 'order-accepted',
  shipped: 'order-shipped',
  delivered: 'order-delivered',
  cancelled: 'order-cancelled',
});
const by = (user) => ({ name: user.name, role: user.role });

/** Buying, and the life of an order. Inside a transaction every step waits for the one before: MongoDB needs that. */
export function createOrderService({ store, shelves, transfers, memberships, delivery, notices, clock }) {
  /** Takes everything from the shelves, or throws and leaves all of it there. */
  async function takeGoods(tx, basket, way, { fromHere, fromThere }) {
    const short = [];
    for (const item of fromHere) {
      if (!(await shelves.take(tx, way.warehouse.id, item))) short.push(item.productId);
    }
    for (const item of fromThere) {
      if (!(await shelves.take(tx, way.from.id, item))) throw wayChanged();
    }
    if (short.length === 0) return;
    if (way.kind !== 'near') throw wayChanged();
    const stockOf = await shelves.read(short, tx);
    const error = basket.shortage(short);
    for (const item of error.details.items) item.available = stockOf(way.warehouse.id, item.productId);
    throw error;
  }

  /** Counts as sold, and makes sure that nobody took the product out of the shop meanwhile. */
  async function countSold(tx, items) {
    for (const { productId, quantity } of items) {
      const forSale = { _id: productId, status: 'approved' };
      if (!(await tx.products.update(forSale, { $inc: { sold: quantity } }))) throw wayChanged();
    }
  }

  function sameRequest(order, requestHash) {
    if (order.requestHash === requestHash) return order;
    const { _id, number } = order;
    throw new AppError('ORDER_EXISTS', `We already have this order. It is ${number}.`, {
      order: { id: String(_id), number },
    });
  }

  function checkTotal({ totalCents }, expectedCents = totalCents) {
    if (totalCents === expectedCents) return;
    throw new AppError('PRICE_CHANGED', 'A price changed a moment ago. Look at the new total first.');
  }

  /** A business gets its invoice from the order, so its name and number must be known before. */
  function checkBuyer(user) {
    if (user.role === 'restaurant' && !user.business) throw conflict('Fill in your business details first.');
  }

  /** @returns {Promise<{ order: any, created: boolean }>} */
  async function place(user, request, idempotencyKey) {
    const { items, delivery: time, reference } = request;
    const requestHash = fingerprint(request);
    const earlier = { 'customer.id': user._id, idempotencyKey };
    const existing = await store.orders.findOne(earlier);
    if (existing) return { order: sameRequest(existing, requestHash), created: false };

    checkBuyer(user);
    checkQuantities(user, items);
    const meals = findMeals(request.meals).map(({ recipe, people, portion }) => {
      return { recipeId: recipe.id, name: recipe.name, meal: recipe.meal, people, portion };
    });
    const address = locateAddress(request.address);
    const places = placesFor(items);
    const basket = await readBasket({ store, shelves }, items, address, user);
    const way = basket.choose(request.way);
    const { id: warehouseId, km, ...warehouse } = way.warehouse;
    await delivery.prepare(time, way);
    const parts = splitItems(items, way, basket.missing);
    const { lines, goods } = basket;
    const now = clock();
    const readyDay = way.from && supplyDay(dayOf(now), way.transferKm);
    try {
      return await store.transaction(async (tx) => {
        const repeated = await tx.orders.findOne(earlier);
        if (repeated) return { order: sameRequest(repeated, requestHash), created: false };
        const plus = await memberships.pay(tx, user, now);
        const fees = { km, transferKm: way.transferKm, plus: plus.counts, plusCents: plus.dueCents };
        const totals = totalsFor(goods.goodsCents, fees);
        checkTotal(totals, request.expectedCents);
        await takeGoods(tx, basket, way, parts);
        await countSold(tx, items);
        await delivery.take(tx, warehouseId, time, places);
        const order = await tx.orders.insert({
          number: newCode('FC'),
          customer: { id: user._id, name: user.name, email: user.email },
          business: user.business,
          reference,
          meals,
          items: lines.map(({ offer: _offer, ...line }) => line),
          warehouse: { id: warehouseId, ...warehouse },
          km,
          from: way.from && { id: way.from.id, name: way.from.name, town: way.from.town },
          readyDay,
          arrived: way.from === null,
          places,
          ...goods,
          driverCents: driverFor(km),
          ...totals,
          address,
          delivery: time,
          status: 'pending',
          runId: null,
          history: [{ status: 'pending', at: now, by: by(user) }],
          idempotencyKey,
          requestHash,
          createdAt: now,
        });
        if (way.from) {
          const names = new Map(
            lines.map(({ productId, name, unit }) => [String(productId), { name, unit }]),
          );
          const moved = parts.fromThere.map((item) => ({ ...item, ...names.get(item.productId) }));
          const plan = { way, day: readyDay, items: moved, order };
          await transfers.planForOrder(tx, plan);
        }
        await notices.tellStore(tx, warehouseId, 'order-new', order);
        return { order, created: true };
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      return { order: sameRequest(await store.orders.findOne(earlier), requestHash), created: false };
    }
  }

  /** Who has to know about a step. Nobody is told what they just did themselves. */
  async function spread(tx, order, user) {
    const kind = TOLD[order.status];
    const isBuyer = String(order.customer.id) === String(user._id);
    if (isBuyer) await notices.tellStore(tx, order.warehouse.id, kind, order);
    else await notices.tell(tx, [order.customer.id], kind, order);
    if (order.status === 'processing' && order.arrived && !order.runId) await notices.tellDrivers(tx, order);
  }

  /** The status and the run are part of the search: whoever comes second finds nothing. */
  async function move(tx, order, status, user) {
    const moved = await tx.orders.update(
      { _id: order._id, status: order.status, runId: order.runId },
      { $set: { status }, $push: { history: { status, at: clock(), by: by(user) } } },
    );
    if (!moved) throw conflict('Somebody else changed this order a moment ago. Load it again.');
    await spread(tx, moved, user);
    return moved;
  }

  async function cancel(tx, order, user) {
    if (order.runId) throw conflict('This order is on a run. Delete the run first.');
    const cancelled = await move(tx, order, 'cancelled', user);
    const waiting = await transfers.release(tx, order);
    for (const { productId, quantity } of order.items) {
      const here = quantity - (waiting.get(String(productId)) ?? 0);
      if (here > 0) await shelves.put(tx, order.warehouse.id, { productId, quantity: here });
      await tx.products.update({ _id: productId }, { $inc: { sold: -quantity } });
    }
    await delivery.giveBack(tx, order);
    await memberships.giveBack(tx, order);
    return cancelled;
  }

  const get = async (source, filter) => {
    const order = await source.orders.findOne(filter);
    if (!order) throw notFound('The order');
    return order;
  };
  /** What leaves this service. Inside it an order stays as it is saved. */
  const show = async (order) => (await withPhotos(store, [order]))[0];
  async function list(filter, paging) {
    const found = await findPage(store.orders, filter, { ...paging, sort: NEWEST_FIRST });
    return { ...found, rows: await withPhotos(store, found.rows) };
  }

  /** What the customer may know about the way: who comes, and how many stops are before. Never where those are. */
  async function withTrip(order) {
    const isTaken = order.status === 'shipped' || (order.status === 'processing' && order.runId);
    const run = isTaken && (await store.runs.findOne({ _id: order.runId }));
    if (!run) return { ...order, trip: null };
    const own = run.stops.findIndex(
      ({ kind, orders }) => kind === 'home' && orders.some(({ id }) => String(id) === String(order._id)),
    );
    const stopsBefore = run.stops.slice(0, own).filter(({ doneAt }) => !doneAt).length;
    const [driver] = run.driver.name.split(' ');
    return { ...order, trip: { driver, plate: run.vehicle.plate, stopsBefore } };
  }

  return {
    async checkout(user, request, idempotencyKey) {
      const { order, created } = await place(user, request, idempotencyKey);
      return { order: await show(order), created };
    },
    /** For the driver, whose steps are part of a run. */
    move,

    /** The same numbers as checkout, without buying, for every way there is. */
    async quote(buyer, { items, to }) {
      checkQuantities(buyer, items);
      const home = to && locateHome(to, 'to');
      const basket = await readBasket({ store, shelves }, items, home, buyer);
      const { lines } = basket;
      const { goodsCents } = basket.goods;
      const plus = plusOf(buyer, clock());
      const { missing, problems } = await basket.gaps();
      const fees = { plus: plus.counts, plusCents: plus.dueCents };
      const describe = async (way) => ({
        ...way,
        ...totalsFor(goodsCents, { km: way.km, transferKm: way.transferKm, ...fees }),
        days: await delivery.list(way, placesFor(items)),
      });
      return {
        ...(await show({ items: lines })),
        goodsCents,
        plusCents: plus.dueCents,
        freeFromCents: freeFrom(plus.counts),
        nearKm: DELIVERY.nearKm,
        farFromCents: DELIVERY.farFromCents,
        warehouse: basket.nearest,
        problem: basket.tooFar(),
        missing,
        problems,
        ways: problems.length > 0 ? [] : await Promise.all(basket.ways.map(describe)),
      };
    },

    listOwn: (user, paging) => list({ 'customer.id': user._id }, paging),
    // Somebody else's order looks the same as one that does not exist.
    getOwn: async (user, id) => show(await withTrip(await get(store, { _id: id, 'customer.id': user._id }))),

    async cancelOwn(user, id) {
      const cancelled = await store.transaction(async (tx) => {
        const order = await get(tx, { _id: id, 'customer.id': user._id });
        if (order.status !== 'pending')
          throw conflict('This order can no longer be cancelled. Please call us.');
        await memberships.refuseUsed(tx, order);
        return cancel(tx, order, user);
      });
      return show(cancelled);
    },

    /** A store does not see the email of a customer, so it cannot search for one either. */
    listAll(user, { q, status, day, warehouseId: asked, waiting, ...paging }) {
      const warehouseId = buildingFor(user, asked);
      const text = q && contains(q);
      const keys = [
        'number',
        'customer.name',
        'business.name',
        ...(ownBuilding(user) ? [] : ['customer.email']),
      ];
      const found = text && { $or: keys.map((key) => ({ [key]: text })) };
      const chosen = {
        ...(status && { status }),
        ...(day && { 'delivery.day': day }),
        ...(warehouseId && { 'warehouse.id': warehouseId }),
      };
      return list({ $and: [{ ...found }, chosen, waiting ? WAITING_FOR_RUN : {}] }, paging);
    },
    async getAny(user, id) {
      const order = await get(store, { _id: id });
      refuseForeign(user, order.warehouse.id, 'The order');
      return show(order);
    },

    async changeStatus(user, id, { status }) {
      const changed = await store.transaction(async (tx) => {
        const order = await get(tx, { _id: id });
        refuseForeign(user, order.warehouse.id, 'The order');
        if (!canMove(order.status, status)) {
          throw conflict(`An order that is ${order.status} cannot become ${status}.`);
        }
        return status === 'cancelled' ? cancel(tx, order, user) : move(tx, order, status, user);
      });
      return show(changed);
    },
  };
}
