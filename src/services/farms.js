import { notFound } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { locate } from './locate.js';

const FIELDS = Object.freeze({ name: 'town', postalCode: 'postalCode', pin: 'pin' });
const FOR_SALE = Object.freeze({ status: 'approved' });

/** The farms behind the products. A farm has the id of its farmer, so a farmer can only have one. */
export function createFarmService({ store }) {
  async function withCounts(farms) {
    const counts = await store.products.aggregate([
      { $match: FOR_SALE },
      { $group: { _id: '$farmId', products: { $sum: 1 } } },
    ]);
    const products = new Map(counts.map((row) => [String(row._id), row.products]));
    return farms.map((farm) => ({ ...farm, products: products.get(String(farm._id)) ?? 0 }));
  }
  const withCount = async (farm) => (await withCounts([farm]))[0];

  return {
    async listShop() {
      const farms = await withCounts(await store.farms.find({}, { sort: { name: 1 } }));
      return farms.filter(({ products }) => products > 0);
    },

    async getFromShop(id) {
      const farm = await store.farms.findOne({ _id: id });
      const found = farm && (await withCount(farm));
      if (!found || found.products === 0) throw notFound('The farm');
      return found;
    },

    async getOwn(user) {
      const farm = await store.farms.findOne({ _id: user._id });
      return farm && withCount(farm);
    },

    async save(user, { name, story, town, postalCode, pin }) {
      const { name: place, lat, lng } = locate({ name: town, postalCode, pin }, FIELDS);
      const farm = { name, story, town: place, postalCode, lat, lng };
      const change = () => store.farms.update({ _id: user._id }, { $set: farm });
      const saved =
        (await change()) ??
        (await store.farms.insert({ _id: user._id, ...farm }).catch((error) => {
          if (isDuplicate(error)) return change();
          throw error;
        }));
      return withCount(saved);
    },
  };
}
