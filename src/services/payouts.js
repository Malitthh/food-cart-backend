import { AppError, conflict, notFound } from '../errors.js';
import { bonusFor } from '../rules/money.js';

const LAST = 50;
const NEWEST_FIRST = Object.freeze({ at: -1 });
const ON_THE_WAY = Object.freeze(['pending', 'processing', 'shipped']);
const sum = (rows) => rows.reduce((total, { cents }) => total + cents, 0);

/** What a farm gets for its part of an order. */
const partOf = (order, farmId) =>
  order.items
    .filter(({ farm }) => String(farm.id) === String(farmId))
    .reduce((total, line) => total + line.farmCents * line.quantity, 0);

/** The money of the farmers. Buttercup writes down what it owes and what it paid; the bank moves the money. */
export function createPayoutService({ store, clock }) {
  const unpaidOf = (source, farmId) => source.earnings.find({ farmId, payoutId: null });

  return {
    /** Called at the door, inside the transaction that finishes the order. */
    async earn(tx, order) {
      const farms = new Set(order.items.map(({ farm }) => String(farm.id)));
      for (const farmId of farms) {
        await tx.earnings.insert({
          farmId,
          orderId: order._id,
          orderNumber: order.number,
          cents: partOf(order, farmId),
          at: clock(),
          payoutId: null,
        });
      }
    },

    async ownEarnings(user) {
      const own = { farmId: user._id };
      const [open, unpaid, sales, payouts] = await Promise.all([
        store.orders.find({ 'items.farm.id': user._id, status: { $in: ON_THE_WAY } }),
        unpaidOf(store, user._id),
        store.earnings.find(own, { sort: NEWEST_FIRST, limit: LAST }),
        store.payouts.find(own, { sort: NEWEST_FIRST }),
      ]);
      return {
        comingCents: open.reduce((total, order) => total + partOf(order, user._id), 0),
        unpaidCents: sum(unpaid),
        paidCents: sum(payouts),
        sales,
        payouts,
      };
    },

    /** Every farm that waits for money, the largest amount first. */
    async list() {
      const rows = await store.earnings.aggregate([
        { $match: { payoutId: null } },
        { $group: { _id: '$farmId', unpaidCents: { $sum: '$cents' }, orders: { $sum: 1 } } },
        { $sort: { unpaidCents: -1, _id: 1 } },
      ]);
      const farms = await store.farms.find({ _id: { $in: rows.map(({ _id }) => _id) } });
      const names = new Map(farms.map((farm) => [String(farm._id), farm.name]));
      return rows.map(({ _id, unpaidCents, orders }) => {
        const id = String(_id);
        const bonusCents = bonusFor(unpaidCents);
        const payCents = unpaidCents + bonusCents;
        return { farm: { id, name: names.get(id) }, unpaidCents, bonusCents, payCents, orders };
      });
    },

    /**
     * Marks each earning as paid only if nobody did it before, so two clicks never pay twice.
     * `expectedCents` is what the admin sent to the bank. A sale that came later waits for the next payout.
     */
    record: (admin, farmId, expectedCents) =>
      store.transaction(async (tx) => {
        const farm = await tx.farms.findOne({ _id: farmId });
        if (!farm) throw notFound('The farm');
        const unpaid = await unpaidOf(tx, farm._id);
        if (unpaid.length === 0) throw conflict('Nothing waits to be paid to this farm.');
        const earned = sum(unpaid);
        const bonusCents = bonusFor(earned);
        if (earned + bonusCents !== expectedCents) {
          throw new AppError('PAYOUT_CHANGED', 'More was sold meanwhile. Look at the new amount first.');
        }
        const payout = await tx.payouts.insert({
          farmId: farm._id,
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
