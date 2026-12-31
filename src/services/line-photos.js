import { switchedOff } from './open-farms.js';

/**
 * Adds to each line the photo that its product shows in the shop today, or null. It is asked each time and never
 * saved: a photo is deleted when the next one comes, and a refused one must not come back through an old order.
 *
 * @param {{ items: { productId: any }[] }[]} orders orders, or anything else with such lines
 */
export async function withPhotos(store, orders) {
  const ids = orders.flatMap(({ items }) => items.map(({ productId }) => productId));
  const filter = { _id: { $in: ids }, status: 'approved', photoId: { $ne: null } };
  const products = await store.products.find(filter);
  const off = await switchedOff(
    store,
    products.map(({ farmId }) => farmId),
  );
  const open = products.filter(({ farmId }) => !off.has(String(farmId)));
  const photoOf = new Map(open.map(({ _id, photoId }) => [String(_id), photoId]));
  return orders.map((order) => ({
    ...order,
    items: order.items.map((line) => ({ ...line, photoId: photoOf.get(String(line.productId)) ?? null })),
  }));
}
