import { AppError, conflict, notFound } from '../errors.js';
import { bonusFor } from '../rules/money.js';
import { ownBuilding } from './reach.js';

const LAST = 50;
const NEWEST_FIRST = Object.freeze({ at: -1 });
const ON_THE_WAY = Object.freeze(['pending', 'processing', 'shipped']);
const sum = (rows) => rows.reduce((total, { cents }) => total + cents, 0);
const isSame = (one, other) => String(one) === String(other);

/** What a farm gets for its part of an order. */
const farmPart = (order, farmId) =>
  order.items
    .filter(({ farm }) => isSame(farm.id, farmId))
    .reduce((total, line) => total + line.farmCents * line.quantity, 0);

/** The store that packs gets its share, and a store that sent goods there gets the fee for that. */
const storePart = ({ warehouse, from, storeCents, transferCents }, id) =>
  (isSame(warehouse.id, id) ? storeCents : 0) + (from && isSame(from.id, id) ? transferCents : 0);

/** Everybody who gets a part of this order. @param {any} order @param {any} driverId */
function shares(order, driverId) {
  const farms = [...new Set(order.items.map(({ farm }) => String(farm.id)))];
  const stores = [order.warehouse, order.from].filter(Boolean);
  const rows = [
    ...farms.map((id) => ({ kind: 'farm', payeeId: id, cents: farmPart(order, id) })),
    ...stores.map(({ id }) => ({ kind: 'store', payeeId: id, cents: storePart(order, id) })),
    { kind: 'driver', payeeId: driverId, cents: order.driverCents },
  ];
  return rows.filter(({ cents }) => cents > 0);
}

/** Whose money this person may see: the own farm, the own store, or the own trips. */
export function payeeOf(user) {
  if (user.role === 'store') return { kind: 'store', payeeId: ownBuilding(user) };
  return { kind: user.role === 'driver' ? 'driver' : 'farm', payeeId: user._id };
}

/** Farms sell more when more comes back to them, so only they have a bonus. */
const bonusOf = (kind, cents) => (kind === 'farm' ? bonusFor(cents) : 0);

/** The money of our partners. Freshbee writes down what it owes and what it paid; the bank moves the money. */
export function createPayoutService({ store, clock }) {
  const unpaidOf = (source, { kind, payeeId }) => source.earnings.find({ kind, payeeId, payoutId: null });

  const tableOf = (source, kind) =>
    ({ farm: source.farms, store: source.warehouses, driver: source.users })[kind];

  /** @param {{ kind: string, payeeId: any }[]} rows @returns {Promise<(row: any) => any>} who is behind a row */
  async function namesOf(rows) {
    const names = new Map();
    for (const [kind, own] of Map.groupBy(rows, (row) => row.kind)) {
      const ids = own.map(({ payeeId }) => payeeId);
      for (const { _id, name } of await tableOf(store, kind).find({ _id: { $in: ids } })) {
        names.set(`${kind} ${_id}`, name);
      }
    }
    return ({ kind, payeeId }) => ({
      kind,
      id: String(payeeId),
      name: names.get(`${kind} ${payeeId}`) ?? 'Somebody who left',
    });
  }

  /** What is sure to come: the own part of orders that are not at the door yet. */
  const COMING = {
    async farm(id) {
      const open = await store.orders.find({ 'items.farm.id': id, status: { $in: ON_THE_WAY } });
      return open.reduce((total, order) => total + farmPart(order, id), 0);
    },
    async store(id) {
      const here = { $or: [{ 'warehouse.id': id }, { 'from.id': id }] };
      const open = await store.orders.find({ ...here, status: { $in: ON_THE_WAY } });
      return open.reduce((total, order) => total + storePart(order, id), 0);
    },
    async driver(id) {
      const runs = await store.runs.find({ 'driver.id': id, status: { $ne: 'done' } });
      const mine = { runId: { $in: runs.map(({ _id }) => _id) }, status: { $in: ON_THE_WAY } };
      const open = await store.orders.find(mine);
      return open.reduce((total, { driverCents }) => total + driverCents, 0);
    },
  };

  return {
    namesOf,

    /** Called at the door, inside the transaction that finishes the order. */
    async earn(tx, order, driverId) {
      for (const share of shares(order, driverId)) {
        const { _id: orderId, number: orderNumber } = order;
        await tx.earnings.insert({ ...share, orderId, orderNumber, at: clock(), payoutId: null });
      }
    },

    async ownEarnings(user) {
      const own = payeeOf(user);
      const [comingCents, unpaid, sales, payouts] = await Promise.all([
        COMING[own.kind](own.payeeId),
        unpaidOf(store, own),
        store.earnings.find(own, { sort: NEWEST_FIRST, limit: LAST }),
        store.payouts.find(own, { sort: NEWEST_FIRST }),
      ]);
      return { comingCents, unpaidCents: sum(unpaid), paidCents: sum(payouts), sales, payouts };
    },

    /** Everybody who waits for money, the largest amount first. */
    async list() {
      const rows = await store.earnings.aggregate([
        { $match: { payoutId: null } },
        {
          $group: {
            _id: { kind: '$kind', payeeId: '$payeeId' },
            unpaidCents: { $sum: '$cents' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { unpaidCents: -1, _id: 1 } },
      ]);
      const nameOf = await namesOf(rows.map(({ _id }) => _id));
      return rows.map(({ _id, unpaidCents, orders }) => {
        const bonusCents = bonusOf(_id.kind, unpaidCents);
        return { payee: nameOf(_id), unpaidCents, bonusCents, payCents: unpaidCents + bonusCents, orders };
      });
    },

    /**
     * Marks each earning as paid only if nobody did it before, so two clicks never pay twice.
     * `expectedCents` is what the admin sent to the bank. A sale that came later waits for the next payout.
     */
    record: (admin, id, { kind, expectedCents }) =>
      store.transaction(async (tx) => {
        const payee = await tableOf(tx, kind).findOne({ _id: id });
        if (!payee) throw notFound(`The ${kind}`);
        const own = { kind, payeeId: payee._id };
        const unpaid = await unpaidOf(tx, own);
        if (unpaid.length === 0) throw conflict(`Nothing waits to be paid to this ${kind}.`);
        const earned = sum(unpaid);
        const bonusCents = bonusOf(kind, earned);
        if (earned + bonusCents !== expectedCents) {
          throw new AppError('PAYOUT_CHANGED', 'More was sold meanwhile. Look at the new amount first.');
        }
        const payout = await tx.payouts.insert({
          ...own,
          cents: earned + bonusCents,
          bonusCents,
          orders: unpaid.length,
          at: clock(),
          by: { id: admin._id, name: admin.name },
        });
        for (const { _id } of unpaid) {
          const mine = { _id, payoutId: null };
          if (!(await tx.earnings.update(mine, { $set: { payoutId: payout._id } }))) {
            throw conflict('Somebody else recorded this payout a moment ago.');
          }
        }
        return payout;
      }),
  };
}
