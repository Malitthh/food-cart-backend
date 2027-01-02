import { priceFor } from '../rules/prices.js';
import { withPhotos } from './line-photos.js';

const MOST = 3;

/** The same food counts most, such as another kind of apple. After that a price that is close to the old one. */
const distance = (product, wish) =>
  (product.food === wish.food ? 0 : 1_000_000) + Math.abs(product.priceCents - wish.priceCents);

/**
 * For each food that the store of this home lacks: others of its kind that are there, enough of them.
 *
 * @param {object} asked
 * @param {{ productId: string, quantity: number }[]} asked.wanted
 * @param {Map<string, any>} asked.products what the basket has
 * @param {string[]} asked.taken these are in the basket already
 * @returns {Promise<Map<string, any[]>>}
 */
export async function findSimilar({ store, stockOf: read, buyer, warehouseId, wanted, products, taken }) {
  const wishes = wanted.filter(({ productId }) => products.has(productId));
  if (!warehouseId || wishes.length === 0) return new Map();
  const categories = [...new Set(wishes.map(({ productId }) => products.get(productId).category))];
  const others = await store.products.find({
    ...{ status: 'approved', category: { $in: categories } },
    _id: { $nin: taken },
  });
  const stockOf = await read(others.map(({ _id }) => _id));

  const similarTo = ({ productId, quantity }) => {
    const wish = products.get(productId);
    return others
      .filter(({ _id, category }) => category === wish.category && stockOf(warehouseId, _id) >= quantity)
      .sort((one, other) => distance(one, wish) - distance(other, wish))
      .slice(0, MOST)
      .map((product) => ({
        productId: product._id,
        ...{ name: product.name, unit: product.unit, image: product.image },
        priceCents: priceFor(product, quantity, buyer).priceCents,
        normalCents: product.priceCents,
      }));
  };
  const rows = await withPhotos(
    store,
    wishes.map((wish) => ({ id: wish.productId, items: similarTo(wish) })),
  );
  return new Map(rows.map(({ id, items }) => [id, items]));
}
