import { conflict } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';

const NEWEST_FIRST = Object.freeze({ at: -1 });

/** Everybody can read a review, so it shows "Emma C." and never the whole name. */
function shortName(name) {
  const [first, ...others] = name.split(/\s+/);
  return others.length > 0 ? `${first} ${others.at(-1)[0]}.` : first;
}

/** What customers say about a product. The sum and the count sit on the product, so a list needs no extra work. */
export function createReviewService({ store, products, clock }) {
  const wasDelivered = (source, user, productId) =>
    source.orders.findOne({
      'customer.id': user._id,
      status: 'delivered',
      'items.productId': productId,
    });

  const save = (user, productId, { stars, text }) =>
    store.transaction(async (tx) => {
      if (!(await wasDelivered(tx, user, productId))) {
        throw conflict('You can review a product after it was delivered to you.');
      }
      const own = { productId, customerId: user._id };
      const earlier = await tx.reviews.findOne(own);
      const content = { stars, text, author: shortName(user.name), at: clock() };
      const review = earlier
        ? await tx.reviews.update({ _id: earlier._id }, { $set: content })
        : await tx.reviews.insert({ ...own, ...content });
      const change = { ratingSum: stars - (earlier?.stars ?? 0), ratingCount: earlier ? 0 : 1 };
      await tx.products.update({ _id: productId }, { $inc: change });
      return { review, created: !earlier };
    });

  return {
    async list(productId, paging) {
      await products.getFromShop(productId);
      return findPage(store.reviews, { productId }, { ...paging, sort: NEWEST_FIRST });
    },

    async getOwn(user, productId) {
      await products.getFromShop(productId);
      const [review, order] = await Promise.all([
        store.reviews.findOne({ productId, customerId: user._id }),
        wasDelivered(store, user, productId),
      ]);
      return { allowed: order !== null, review };
    },

    /** @returns {Promise<{ review: any, created: boolean }>} */
    async write(user, productId, input) {
      const { _id } = await products.getFromShop(productId);
      try {
        return await save(user, _id, input);
      } catch (error) {
        if (!isDuplicate(error)) throw error;
        // Two clicks at the same moment: the first one is saved now, so this one becomes a change.
        return save(user, _id, input);
      }
    },
  };
}
