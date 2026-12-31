import { conflict } from '../errors.js';

const MOST = 100;

/** The products a customer marked with a heart. */
export function createFavouriteService({ store, products }) {
  const find = (user, id) => user.favourites.find((saved) => String(saved) === id);

  return {
    /** Last added first. A product that left the shop is hidden, and is back when the shop has it again. */
    async list(user) {
      const inShop = await products.getManyFromShop(user.favourites);
      const byId = new Map(inShop.map((product) => [String(product._id), product]));
      return user.favourites
        .toReversed()
        .map((id) => byId.get(String(id)))
        .filter(Boolean);
    },

    async add(user, id) {
      const { _id } = await products.getFromShop(id);
      const added = await store.users.update(
        { _id: user._id, favourites: { $ne: _id }, [`favourites.${MOST - 1}`]: { $exists: false } },
        { $push: { favourites: _id } },
      );
      if (added) return;
      const { favourites } = await store.users.findOne({ _id: user._id });
      if (!find({ favourites }, id)) throw conflict(`You can keep ${MOST} favourites. Remove one first.`);
    },

    async remove(user, id) {
      const saved = find(user, id);
      if (saved) await store.users.update({ _id: user._id }, { $pull: { favourites: saved } });
    },
  };
}
