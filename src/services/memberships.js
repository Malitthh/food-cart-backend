import { AppError, conflict } from '../errors.js';
import { PLUS, deliveryFor } from '../rules/money.js';

const DAY = 24 * 60 * 60 * 1000;

const endOf = (start) => new Date(start.getTime() + PLUS.days * DAY);
const isPaid = (plus, now) => plus.until !== null && plus.until > now;

/** Buttercup Plus. Nobody types a card number: the fee is a line on the first order of each 30 days. */
export const plusOf = (user, now) => {
  const plus = user?.plus ?? { active: false, until: null };
  const paid = isPaid(plus, now);
  const counts = user?.role === 'customer' && (plus.active || paid);
  return { counts, dueCents: counts && !paid ? PLUS.cents : 0 };
};

/** Did this order cost less because of the membership? */
const isCheaper = ({ goodsCents, km, deliveryCents }) => deliveryCents < deliveryFor(goodsCents, { km });

export function createMembershipService({ store }) {
  return {
    /** Leaving stops the next fee. The days that are paid stay. */
    save: (user, active) => store.users.update({ _id: user._id }, { $set: { 'plus.active': active } }),

    /**
     * Part of a checkout. It writes the account and does not only read it: then two orders at once pay one fee,
     * and an account that closes at this moment gets no new order.
     */
    async pay(tx, user, now) {
      const same = { _id: user._id, active: true, sessionVersion: user.sessionVersion };
      const account = await tx.users.update(same, { $inc: { turns: 1 } });
      if (!account) throw new AppError('NOT_SIGNED_IN', 'Please sign in again.');
      const member = plusOf(account, now);
      if (member.dueCents > 0) await tx.users.update(same, { $set: { 'plus.until': endOf(now) } });
      return member;
    },

    /** Otherwise people order with free delivery, cancel the order with the fee, and leave. */
    async refuseUsed(tx, order) {
      if (order.plusCents === 0) return;
      const later = { 'customer.id': order.customer.id, createdAt: { $gte: order.createdAt } };
      const others = await tx.orders.find({ ...later, plusCents: 0, status: { $ne: 'cancelled' } });
      const used = others.find((other) => isCheaper(other) && other.createdAt < endOf(order.createdAt));
      if (!used) return;
      throw conflict(
        `This order pays for Buttercup Plus, and ${used.number} already uses it. Cancel that one first, or call us.`,
      );
    },

    /** The order that carried the fee was cancelled, so the next one carries it. A later payment stays. */
    giveBack: (tx, order) =>
      order.plusCents > 0 &&
      tx.users.update(
        { _id: order.customer.id, 'plus.until': endOf(order.createdAt) },
        { $set: { 'plus.until': null } },
      ),
  };
}
