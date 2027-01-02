import { invalidField } from '../errors.js';
import { buildingFor } from './reach.js';
import {
  DEFAULT_REPORT_DAYS,
  MAX_REPORT_DAYS,
  SHOP_OFFSET,
  addDays,
  dayOf,
  daysBetween,
  startOf,
} from '../rules/days.js';

const TOP = 10;
const GOODS = Object.freeze({ goodsCents: { $sum: '$items.lineCents' } });
const LARGEST_FIRST = Object.freeze({ $sort: { goodsCents: -1, _id: 1 } });

const STREAMS = Object.freeze([
  ...['goodsCents', 'deliveryCents', 'transferCents', 'plusCents'],
  ...['farmersCents', 'storeCents', 'driverCents'],
]);
const ADD_STREAMS = Object.freeze(Object.fromEntries(STREAMS.map((key) => [key, { $sum: `$${key}` }])));

function totalOf(rows) {
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const totals = Object.fromEntries(STREAMS.map((key) => [key, sum(key)]));
  const orders = sum('orders');
  const { storeCents, driverCents, transferCents, ...others } = totals;
  const paidCents = others.goodsCents + others.deliveryCents + transferCents + others.plusCents;
  // The fee for bringing goods over goes to the store that sends them, so it counts as money of the stores.
  const storesCents = storeCents + transferCents;
  return {
    ...others,
    transferCents,
    storesCents,
    driversCents: driverCents,
    paidCents,
    revenueCents: paidCents - others.farmersCents - storesCents - driverCents,
    orders,
    averageCents: orders === 0 ? 0 : Math.round(totals.goodsCents / orders),
  };
}

/** Numbers for the people who run Freshbee. */
export function createReportService({ store, shelves, clock }) {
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
      const isBusiness = { $ifNull: ['$business.abn', null] };
      const [perDay, topProducts, byCategory, topFarms, perBuyer, byWarehouse, [bonus]] = await Promise.all([
        store.orders.aggregate([
          counted,
          { $project: { day, ...Object.fromEntries(STREAMS.map((key) => [key, 1])) } },
          { $group: { _id: '$day', ...ADD_STREAMS, orders: { $sum: 1 } } },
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
              ...GOODS,
            },
          },
          LARGEST_FIRST,
          { $limit: TOP },
        ]),
        store.orders.aggregate([
          counted,
          { $unwind: '$items' },
          { $group: { _id: '$items.category', ...GOODS } },
          LARGEST_FIRST,
        ]),
        store.orders.aggregate([
          counted,
          { $sort: { createdAt: 1 } },
          { $unwind: '$items' },
          { $group: { _id: '$items.farm.id', name: { $last: '$items.farm.name' }, ...GOODS } },
          LARGEST_FIRST,
          { $limit: TOP },
        ]),
        store.orders.aggregate([
          counted,
          { $project: { abn: isBusiness, goodsCents: 1 } },
          {
            $group: {
              _id: { $cond: [{ $eq: ['$abn', null] }, 'homes', 'restaurants'] },
              goodsCents: { $sum: '$goodsCents' },
            },
          },
        ]),
        store.orders.aggregate([
          counted,
          {
            $group: {
              _id: '$warehouse.id',
              name: { $last: '$warehouse.name' },
              goodsCents: { $sum: '$goodsCents' },
              orders: { $sum: 1 },
            },
          },
          LARGEST_FIRST,
        ]),
        store.payouts.aggregate([
          { $match: { at: between } },
          { $group: { _id: null, cents: { $sum: '$bonusCents' } } },
        ]),
      ]);

      const named = ({ _id, ...row }) => ({ id: String(_id), ...row });
      const boughtBy = (buyer) => perBuyer.find(({ _id }) => _id === buyer)?.goodsCents ?? 0;
      const totals = totalOf(perDay);
      const bonusCents = bonus?.cents ?? 0;
      return {
        ...totals,
        bonusCents,
        keptCents: totals.revenueCents - bonusCents,
        byDay: days.map((name) => {
          const { goodsCents, revenueCents, orders } = totalOf(perDay.filter(({ _id }) => _id === name));
          return { day: name, goodsCents, revenueCents, orders };
        }),
        topProducts: topProducts.map(named),
        byCategory: byCategory.map(({ _id, goodsCents }) => ({ category: _id, goodsCents })),
        topFarms: topFarms.map(named),
        byWarehouse: byWarehouse.map(named),
        byBuyer: { homesCents: boughtBy('homes'), restaurantsCents: boughtBy('restaurants') },
      };
    },

    /** What waits for somebody in one store, or in all of them for the admin. */
    async summary(user, { warehouseId: asked }) {
      const warehouseId = buildingFor(user, asked);
      const here = warehouseId ? { 'warehouse.id': warehouseId } : {};
      const accepted = { ...here, status: 'processing' };
      const open = { status: { $in: ['pending', 'processing'] } };
      const coming = { status: 'on-the-way', ...(warehouseId && { 'to.id': warehouseId }) };
      const counts = {
        pending: store.orders.count({ ...here, status: 'pending' }),
        processing: store.orders.count(accepted),
        waitingForGoods: store.orders.count({ ...here, ...open, arrived: false }),
        waitingForRun: store.orders.count({ ...accepted, runId: null, arrived: true }),
        shipped: store.orders.count({ ...here, status: 'shipped' }),
        driving: store.runs.count({ ...here, status: 'driving' }),
        coming: store.transfers.count(coming),
        lowStock: shelves.countLow(warehouseId && { warehouseId }),
      };
      const values = await Promise.all(Object.values(counts));
      return Object.fromEntries(Object.keys(counts).map((key, index) => [key, values[index]]));
    },
  };
}
