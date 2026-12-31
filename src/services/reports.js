import { invalidField } from '../errors.js';
import {
  DEFAULT_REPORT_DAYS,
  MAX_REPORT_DAYS,
  SHOP_OFFSET,
  addDays,
  dayOf,
  daysBetween,
  startOf,
} from '../rules/days.js';
import { LOW_STOCK } from './products.js';

const TOP_PRODUCTS = 10;
const SUM_OF_COSTS = Object.freeze({
  $sum: { $map: { input: '$items', as: 'line', in: { $multiply: ['$$line.costCents', '$$line.quantity'] } } },
});

/** Numbers for the people who run the shop. Income is the goods; the delivery fee pays for the delivery. */
export function createReportService({ store, clock }) {
  function range({ from, to }) {
    const last = to ?? dayOf(clock());
    const first = from ?? addDays(last, 1 - DEFAULT_REPORT_DAYS);
    const days = daysBetween(first, last);
    if (days.length === 0) throw invalidField('from', 'The start must be before the end');
    if (days.length > MAX_REPORT_DAYS) throw invalidField('from', `Choose at most ${MAX_REPORT_DAYS} days`);
    return { days, between: { $gte: startOf(first), $lt: startOf(addDays(last, 1)) } };
  }

  return {
    async sales(query) {
      const { days, between } = range(query);
      const counted = { $match: { createdAt: between, status: { $ne: 'cancelled' } } };
      const day = { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: SHOP_OFFSET } };
      const [perDay, perProduct, perCategory] = await Promise.all([
        store.orders.aggregate([
          counted,
          { $project: { day, goodsCents: 1, costCents: SUM_OF_COSTS } },
          {
            $group: {
              _id: '$day',
              incomeCents: { $sum: '$goodsCents' },
              costCents: { $sum: '$costCents' },
              orders: { $sum: 1 },
            },
          },
        ]),
        store.orders.aggregate([
          counted,
          { $sort: { createdAt: 1 } },
          { $unwind: '$items' },
          {
            $group: {
              _id: '$items.productId',
              name: { $last: '$items.name' },
              quantity: { $sum: '$items.quantity' },
              incomeCents: { $sum: '$items.lineCents' },
            },
          },
          { $sort: { incomeCents: -1, _id: 1 } },
          { $limit: TOP_PRODUCTS },
        ]),
        store.orders.aggregate([
          counted,
          { $unwind: '$items' },
          { $group: { _id: '$items.category', incomeCents: { $sum: '$items.lineCents' } } },
          { $sort: { incomeCents: -1, _id: 1 } },
        ]),
      ]);

      const byDay = new Map(perDay.map((row) => [row._id, row]));
      const total = (key) => perDay.reduce((sum, row) => sum + row[key], 0);
      const incomeCents = total('incomeCents');
      const costCents = total('costCents');
      const orders = total('orders');
      return {
        incomeCents,
        costCents,
        profitCents: incomeCents - costCents,
        orders,
        averageCents: orders === 0 ? 0 : Math.round(incomeCents / orders),
        byDay: days.map((name) => ({
          day: name,
          incomeCents: byDay.get(name)?.incomeCents ?? 0,
          orders: byDay.get(name)?.orders ?? 0,
        })),
        topProducts: perProduct.map(({ _id, ...row }) => ({ id: String(_id), ...row })),
        byCategory: perCategory.map(({ _id, incomeCents: income }) => ({
          category: _id,
          incomeCents: income,
        })),
      };
    },

    async summary() {
      const [pending, processing, shipped, lowStock, waitingForApproval] = await Promise.all([
        store.orders.count({ status: 'pending' }),
        store.orders.count({ status: 'processing' }),
        store.orders.count({ status: 'shipped' }),
        store.products.count(LOW_STOCK),
        store.products.count({ status: 'draft' }),
      ]);
      return { pending, processing, shipped, lowStock, waitingForApproval };
    },
  };
}
