import { invalidField } from '../errors.js';
import { bulkOffer, shopPrice } from '../rules/prices.js';
import { farmStates } from './open-farms.js';

// What the shop, the review by staff and the offers to farms need for a product.

/** Somebody names what the farmer gets. The prices in the shop follow from it. */
export function withPrices(input, farmCents) {
  if (input.bulk && input.bulk.farmCents >= farmCents) {
    throw invalidField('bulk.farmCents', 'The price for many must be lower than the price for one');
  }
  return {
    ...input,
    ...('farmCents' in input && { priceCents: shopPrice(farmCents) }),
    ...('bulk' in input && { bulk: bulkOffer(input.bulk) }),
  };
}

/** A product that nobody has bought or seen yet. */
export const newRow = (input, more) => ({
  ...withPrices(input, input.farmCents),
  rejectionReason: '',
  stock: 0,
  sold: 0,
  ratingSum: 0,
  ratingCount: 0,
  ...more,
});

/** Adds to products what stands in other collections. */
export function createProductReader({ store }) {
  async function withFarms(products) {
    const ids = [...new Set(products.map((product) => String(product.farmId)))];
    const found = await store.farms.find({ _id: { $in: ids } });
    const { off, open } = await farmStates(store, found);
    const farms = new Map(found.map((farm) => [String(farm._id), farm]));
    return products.map((product) => {
      const id = String(product.farmId);
      const { name, town } = farms.get(id);
      return { ...product, farmIsOff: off.has(id), farm: { id, name, town, open: open.has(id) } };
    });
  }

  /** For the farmer and staff, who also see a photo that waits. */
  async function inside(products) {
    const ids = products.map(({ newPhotoId }) => newPhotoId).filter(Boolean);
    const [rows, photos] = await Promise.all([
      withFarms(products),
      ids.length > 0 ? store.photos.find({ _id: { $in: ids } }) : [],
    ]);
    const byId = new Map(photos.map((photo) => [String(photo._id), photo]));
    return rows.map((row) => ({ ...row, newPhoto: byId.get(String(row.newPhotoId)) ?? null }));
  }

  return {
    withFarms,
    inside,
    withFarm: async (product) => (await withFarms([product]))[0],
    insideOne: async (product) => (await inside([product]))[0],
  };
}
