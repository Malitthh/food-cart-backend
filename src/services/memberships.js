import { PLUS } from '../rules/money.js';

const DAY = 24 * 60 * 60 * 1000;

const isPaid = (plus, now) => plus.until !== null && plus.until > now;

/** Pipcart Plus. Nobody types a card number: the fee is a line on the first order of each 30 days. */
export const plusOf = (user, now) => {
  const plus = user?.plus ?? { active: false, until: null };
  const paid = isPaid(plus, now);
  const counts = user?.role === 'customer' && (plus.active || paid);
  return { counts, dueCents: counts && !paid ? PLUS.cents : 0 };
};

export function createMembershipService({ store, clock }) {
  return {
    /** Leaving stops the next fee. The days that are paid stay. */
    save: (user, active) => store.users.update({ _id: user._id }, { $set: { 'plus.active': active } }),

    /** Part of a checkout. Reads the account again there, so two orders at once pay one fee. */
    async pay(tx, user) {
      const now = clock();
      const member = plusOf(await tx.users.findOne({ _id: user._id }), now);
      if (member.dueCents > 0) {
        const until = new Date(now.getTime() + PLUS.days * DAY);
        await tx.users.update({ _id: user._id }, { $set: { 'plus.until': until } });
      }
      return member;
    },

    /** The order that carried the fee was cancelled, so the next one carries it. */
    giveBack: (tx, order) =>
      order.plusCents > 0 && tx.users.update({ _id: order.customer.id }, { $set: { 'plus.until': null } }),
  };
}
