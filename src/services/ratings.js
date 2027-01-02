import { conflict, notFound } from '../errors.js';
import { addDays, dayOf, startOf } from '../rules/days.js';
import { LOW_STARS, averageOf } from '../rules/ratings.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';

const NEWEST_FIRST = Object.freeze({ at: -1 });
const STARS = Object.freeze([1, 2, 3, 4, 5]);
const A_WEEK = 7;
const A_MONTH = 30;
const KEPT_BY = Object.freeze({ store: 'warehouses', driver: 'users' });

/** Stars for the store and for the driver. Their sums sit on the rated row, as with products. */
export function createRatingService({ store, notices, clock }) {
  async function findOrder(source, user, id) {
    const order = await source.orders.findOne({ _id: id, 'customer.id': user._id });
    if (!order) throw notFound('The order');
    return order;
  }

  /** Who did the work. Without a run nobody drove, so there is no driver to rate. */
  async function ratedBy(source, order) {
    const run = order.runId && (await source.runs.findOne({ _id: order.runId }));
    const driver = run && { id: run.driver.id, name: run.driver.name };
    return { store: { id: order.warehouse.id, name: order.warehouse.name }, driver };
  }

  const save = (user, orderId, { about, stars, text }) =>
    store.transaction(async (tx) => {
      const order = await findOrder(tx, user, orderId);
      if (order.status !== 'delivered')
        throw conflict('You can rate an order after it was delivered to you.');
      const rated = (await ratedBy(tx, order))[about];
      if (!rated) throw conflict('Nobody drove this order, so there is no driver to rate.');
      const key = { orderId: order._id, about };
      const earlier = await tx.ratings.findOne(key);
      const content = { stars, text, at: clock() };
      const who = { customerId: user._id, ratedId: rated.id, ratedName: rated.name };
      const rating = earlier
        ? await tx.ratings.update({ _id: earlier._id }, { $set: content })
        : await tx.ratings.insert({ ...key, number: order.number, ...who, ...content });
      const change = { ratingSum: stars - (earlier?.stars ?? 0), ratingCount: earlier ? 0 : 1 };
      await tx[KEPT_BY[about]].update({ _id: rated.id }, { $inc: change });
      await spread(tx, { order, rating, earlier });
      return { rating, created: !earlier };
    });

  /** The rated one hears it once. An admin hears it when the stars are low, also when they fall later. */
  async function spread(tx, { order, rating, earlier }) {
    const news = { _id: order._id };
    if (!earlier && rating.about === 'store') await notices.tellStore(tx, rating.ratedId, 'rating-new', news);
    if (!earlier && rating.about === 'driver') await notices.tell(tx, [rating.ratedId], 'rating-new', news);
    const wasLow = earlier && earlier.stars <= LOW_STARS;
    if (rating.stars <= LOW_STARS && !wasLow) await notices.tellAdmins(tx, 'rating-low', order);
  }

  /** A store and a driver see their own, an admin all of them or one kind. */
  function seenBy(user, { about, who, low } = {}) {
    const stars = low && { stars: { $lte: LOW_STARS } };
    if (user.role === 'store') return { about: 'store', ratedId: user.warehouseId, ...stars };
    if (user.role === 'driver') return { about: 'driver', ratedId: user._id, ...stars };
    return { ...(about && { about }), ...(who && { ratedId: who }), ...stars };
  }

  async function sumUp(filter) {
    const rows = await store.ratings.aggregate([
      { $match: filter },
      { $group: { _id: '$stars', count: { $sum: 1 } } },
    ]);
    const byStars = STARS.map((stars) => rows.find(({ _id }) => _id === stars)?.count ?? 0);
    const ratingCount = byStars.reduce((sum, count) => sum + count, 0);
    const ratingSum = byStars.reduce((sum, count, index) => sum + count * STARS[index], 0);
    return { average: averageOf({ ratingSum, ratingCount }), count: ratingCount, byStars };
  }

  return {
    /** What the buyer can rate, and what the buyer said already. */
    async getOwn(user, orderId) {
      const order = await findOrder(store, user, orderId);
      const [rated, own] = await Promise.all([
        ratedBy(store, order),
        store.ratings.find({ orderId: order._id }),
      ]);
      const part = (about) =>
        rated[about] && { name: rated[about].name, own: own.find((row) => row.about === about) ?? null };
      return { allowed: order.status === 'delivered', store: part('store'), driver: part('driver') };
    },

    /** @returns {Promise<{ rating: any, created: boolean }>} */
    async write(user, orderId, input) {
      try {
        return await save(user, orderId, input);
      } catch (error) {
        if (!isDuplicate(error)) throw error;
        // Two clicks at the same moment: the first one is saved now, so this one becomes a change.
        return save(user, orderId, input);
      }
    },

    list: (user, { about, who, low, ...paging }) =>
      findPage(store.ratings, seenBy(user, { about, who, low }), { ...paging, sort: NEWEST_FIRST }),

    summary: (user, query) => sumUp(seenBy(user, query)),

    /** Everybody who was rated. Who made the most people unhappy lately comes first: that is where to call. */
    async people() {
      const since = startOf(addDays(dayOf(clock()), 1 - A_MONTH));
      const few = { stars: { $lte: LOW_STARS } };
      const countLow = (more) =>
        store.ratings.aggregate([
          { $match: { ...few, ...more } },
          { $group: { _id: '$ratedId', count: { $sum: 1 } } },
        ]);
      const [rows, low, lowNow] = await Promise.all([
        store.ratings.aggregate([
          { $sort: { at: 1 } },
          {
            $group: {
              _id: '$ratedId',
              about: { $last: '$about' },
              name: { $last: '$ratedName' },
              ratingSum: { $sum: '$stars' },
              ratingCount: { $sum: 1 },
            },
          },
        ]),
        countLow({}),
        countLow({ at: { $gte: since } }),
      ]);
      const of = (counts, id) => counts.find(({ _id }) => String(_id) === String(id))?.count ?? 0;
      return rows
        .map(({ _id: id, about, name, ...sums }) => {
          const counts = { low: of(low, id), lowNow: of(lowNow, id) };
          return { id, about, name, average: averageOf(sums), count: sums.ratingCount, ...counts };
        })
        .sort((a, b) => b.lowNow - a.lowNow || a.average - b.average || a.name.localeCompare(b.name));
    },

    /** For the first page of an admin. */
    async overview() {
      const since = startOf(addDays(dayOf(clock()), 1 - A_WEEK));
      const [stores, drivers, low] = await Promise.all([
        sumUp({ about: 'store' }),
        sumUp({ about: 'driver' }),
        store.ratings.count({ stars: { $lte: LOW_STARS }, at: { $gte: since } }),
      ]);
      return { stores, drivers, low };
    },
  };
}
