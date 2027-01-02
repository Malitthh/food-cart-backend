import { APPLICANTS, ROLES } from '../access.js';
import { dayOf, startOf } from '../rules/days.js';
import { OPEN_STATES } from '../rules/order-states.js';
import { troubleOf } from '../rules/waiting.js';

const SHOWN = 20;

/** The first page of an admin: what waits for us, who is here, and which orders are in trouble. */
export function createOverviewService({ store, applications, payouts, ratings, clock }) {
  /** Orders that nobody accepted or nobody brings, the longest wait first. */
  async function inTrouble(now) {
    const open = await store.orders.find({ status: { $in: OPEN_STATES } }, { sort: { createdAt: 1 } });
    return open.map((order) => ({ order, trouble: troubleOf(order, now) })).filter(({ trouble }) => trouble);
  }

  async function countPeople() {
    const sent = await store.applications.aggregate([
      { $match: { status: 'sent' } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]);
    const rows = await store.users.aggregate([
      { $match: { active: true } },
      { $group: { _id: { role: '$role', approved: '$approved' }, count: { $sum: 1 } } },
    ]);
    const count = (role, approved) =>
      rows.find(({ _id }) => _id.role === role && _id.approved === approved)?.count ?? 0;
    return ROLES.map((role) => ({
      role,
      approved: count(role, true),
      waiting: APPLICANTS.includes(role) ? count(role, false) : 0,
      toRead: sent.find(({ _id }) => _id === role)?.count ?? 0,
    }));
  }

  return {
    async read() {
      const now = clock();
      const today = dayOf(now);
      const [papers, products, photos, offers, unpaid, troubles, people, ordersToday, onTheRoad, rated] =
        await Promise.all([
          applications.count(),
          store.products.count({ status: 'draft' }),
          store.photos.count({ status: 'draft' }),
          store.products.count({ status: 'offered' }),
          payouts.list(),
          inTrouble(now),
          countPeople(),
          store.orders.count({ createdAt: { $gte: startOf(today) }, status: { $ne: 'cancelled' } }),
          store.runs.count({ status: 'driving' }),
          ratings.overview(),
        ]);
      return {
        tasks: {
          applications: papers.waiting,
          expiring: papers.expiring,
          products,
          photos,
          offers,
          payouts: unpaid.length,
          payoutCents: unpaid.reduce((sum, { payCents }) => sum + payCents, 0),
          orders: troubles.length,
        },
        people,
        today: { orders: ordersToday, onTheRoad },
        ratings: rated,
        troubles: troubles.slice(0, SHOWN),
      };
    },
  };
}
