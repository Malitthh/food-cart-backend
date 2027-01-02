import { mayUse } from '../access.js';
import { invalidField } from '../errors.js';
import { MAX_CALENDAR_DAYS, addDays, dayOf, daysBetween, monthOf, startOf } from '../rules/days.js';
import { OPEN_STATES, ORDER_STATES } from '../rules/order-states.js';
import { payeeOf } from './payouts.js';
import { ownBuilding } from './reach.js';

const NEWEST_LAST = Object.freeze({ sort: { at: 1 } });
const NOTHING_YET = Object.freeze(Object.fromEntries(ORDER_STATES.map((status) => [status, 0])));

const textOf = ({ day, window, kind, number }) => `${day} ${window ?? ''} ${kind} ${number ?? ''}`;
const inOrder = (a, b) => (textOf(a) < textOf(b) ? -1 : 1);

/** What has a date. Everybody sees the own part of it, and who that is comes from src/access.js alone. */
export function createCalendarService({ store, payouts: money, clock }) {
  /** The days that were asked for. Without them it is the month of the one that is given, or of today. */
  function range({ from, to }) {
    const month = monthOf(from ?? to ?? dayOf(clock()));
    const [first, last] = [from ?? month.first, to ?? month.last];
    const days = daysBetween(first, last).length;
    if (days === 0) throw invalidField('to', 'The end must not be before the start');
    if (days > MAX_CALENDAR_DAYS) throw invalidField('to', `Choose at most ${MAX_CALENDAR_DAYS} days`);
    return { first, last };
  }

  async function runs({ days, warehouse }, own = {}) {
    const here = warehouse && { 'warehouse.id': warehouse };
    const found = await store.runs.find({ ...own, ...here, day: days });
    return found.map((run) => ({ ...run, kind: 'run' }));
  }

  async function ownOrders({ user, days, warehouse }) {
    const here = warehouse && { 'warehouse.id': warehouse };
    const found = await store.orders.find({ 'customer.id': user._id, ...here, 'delivery.day': days });
    return found.map((order) => ({ ...order, ...order.delivery, kind: 'order' }));
  }

  /** The database counts, so a busy month does not travel here as thousands of orders. */
  async function countOrders({ days, warehouse }) {
    const here = warehouse && { 'warehouse.id': warehouse };
    const open = { $and: [{ $in: ['$status', [...OPEN_STATES]] }, { $eq: ['$runId', null] }] };
    const rows = await store.orders.aggregate([
      { $match: { ...here, 'delivery.day': days } },
      {
        $group: {
          _id: { day: '$delivery.day', window: '$delivery.window', status: '$status' },
          count: { $sum: 1 },
          withoutRun: { $sum: { $cond: [open, 1, 0] } },
        },
      },
    ]);
    const times = Map.groupBy(rows, ({ _id: { day, window } }) => `${day} ${window}`);
    return [...times.values()].map((own) => ({
      kind: 'orders',
      day: own[0]._id.day,
      window: own[0]._id.window,
      byStatus: { ...NOTHING_YET, ...Object.fromEntries(own.map(({ _id, count }) => [_id.status, count])) },
      withoutRun: own.reduce((sum, row) => sum + row.withoutRun, 0),
    }));
  }

  async function transfers({ days, warehouse }, own = {}) {
    const here = warehouse && { $or: [{ 'to.id': warehouse }, { 'from.id': warehouse }] };
    const found = await store.transfers.find({ ...own, ...here, day: days });
    return found.map((transfer) => ({ ...transfer, kind: 'transfer' }));
  }

  /** An admin who looks at one store sees its days, not the money of everybody. */
  async function payouts({ moments, warehouse }, own = {}) {
    if (warehouse && own.kind !== 'store') return [];
    const found = await store.payouts.find({ ...own, at: moments }, NEWEST_LAST);
    const nameOf = await money.namesOf(found);
    return found.map((payout) => {
      return { ...payout, kind: 'payout', day: dayOf(payout.at), payee: nameOf(payout) };
    });
  }

  const PARTS = [
    ['run:drive', (asked) => runs(asked, { 'driver.id': asked.user._id })],
    ['order:buy', ownOrders],
    ['farm:own', (asked) => transfers(asked, { 'from.id': asked.user._id })],
    ['earnings:own', (asked) => payouts(asked, payeeOf(asked.user))],
    ['order:manage', countOrders],
    ['run:plan', (asked) => runs(asked)],
    ['stock:manage', (asked) => transfers(asked)],
    ['payout:manage', (asked) => payouts(asked)],
  ];

  return {
    async read(user, { warehouseId: asked, ...query }) {
      const { first, last } = range(query);
      const warehouseId = user.role === 'store' ? ownBuilding(user) : asked;
      // Found first, because a count in the database compares ids, not the text of an address.
      const warehouse = warehouseId && (await store.warehouses.findOne({ _id: warehouseId }))?._id;
      if (warehouseId && !warehouse) return { from: first, to: last, entries: [] };
      const days = { $gte: first, $lte: last };
      const moments = { $gte: startOf(first), $lt: startOf(addDays(last, 1)) };
      const parts = PARTS.filter(([permission]) => mayUse(user.role, permission));
      const found = await Promise.all(parts.map(([, find]) => find({ user, days, moments, warehouse })));
      return { from: first, to: last, entries: found.flat().sort(inOrder) };
    },
  };
}
