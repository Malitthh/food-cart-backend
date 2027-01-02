import { canBring } from '../rules/carry.js';

const LAST = 30;
const NEWEST_FIRST = Object.freeze({ at: -1 });
const WORKING = Object.freeze({ active: true, approved: true });

/** Tells people what happened, as a part of the step itself: no order moves without a word, and no word is wrong. */
export function createNoticeService({ store, clock }) {
  async function tell(tx, userIds, kind, { _id, number = null }) {
    for (const userId of userIds) {
      await tx.notices.insert({ userId, kind, about: _id, number, at: clock() });
    }
  }
  const idsOf = async (tx, filter) => (await tx.users.find({ ...WORKING, ...filter })).map(({ _id }) => _id);

  return {
    tell,
    tellAdmins: async (tx, kind, about) => tell(tx, await idsOf(tx, { role: 'admin' }), kind, about),
    tellStore: async (tx, warehouseId, kind, about) =>
      tell(tx, await idsOf(tx, { role: 'store', warehouseId }), kind, about),

    /** Everybody around who can bring this order, and nobody who cannot. */
    async tellDrivers(tx, order, { except } = {}) {
      const drivers = await tx.users.find({ ...WORKING, role: 'driver' });
      const able = drivers.filter((driver) => canBring(driver, order.warehouse, order));
      const ids = able.map(({ _id }) => _id).filter((id) => String(id) !== String(except));
      await tell(tx, ids, 'job-open', order);
    },

    async list(user) {
      const own = { userId: user._id };
      const [rows, unread] = await Promise.all([
        store.notices.find(own, { sort: NEWEST_FIRST, limit: LAST }),
        store.notices.count({ ...own, readAt: null }),
      ]);
      return { rows, unread };
    },

    /** Only what was on the screen: something newer stays unread. */
    async read(user, ids) {
      for (const _id of ids) {
        await store.notices.update({ _id, userId: user._id, readAt: null }, { $set: { readAt: clock() } });
      }
    },

    /** Takes away what somebody no longer needs. With `older` also all that is too old for the list. */
    async clear(user, ids, older) {
      const own = { userId: user._id };
      const shown = await store.notices.find({ ...own, _id: { $in: ids } }, { sort: NEWEST_FIRST });
      for (const { _id } of shown) await store.notices.remove({ ...own, _id });
      const last = older && shown.at(-1);
      while (last && (await store.notices.remove({ ...own, at: { $lte: last.at } })));
    },

    /** Part of closing an account. */
    async removeAll(tx, userId) {
      while (await tx.notices.remove({ userId }));
    },
  };
}
