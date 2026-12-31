import { invalidField, notFound } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { locate } from './locate.js';
import { switchedOff } from './switched-off.js';

const FIELDS = Object.freeze({ name: 'town', postalCode: 'postalCode', pin: 'pin' });
const FOR_SALE = Object.freeze({ status: 'approved' });

/** Keeps the order that the farmer chose, and leaves out what was not found. */
const inOrder = (ids, products) => {
  const byId = new Map(products.map((product) => [String(product._id), product]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
};

/** The farms behind the products. A farm has the id of its farmer, so a farmer can only have one. */
export function createFarmService({ store, products, photos }) {
  async function withCounts(farms) {
    const counts = await store.products.aggregate([
      { $match: FOR_SALE },
      { $group: { _id: '$farmId', products: { $sum: 1 } } },
    ]);
    const forSale = new Map(counts.map((row) => [String(row._id), row.products]));
    return farms.map((farm) => ({ ...farm, products: forSale.get(String(farm._id)) ?? 0 }));
  }

  /** For the farmer. A product that was deleted meanwhile is left out, so the form can be saved again. */
  async function forOwner(farm) {
    const ids = farm.favourites ?? [];
    const [[counted], own] = await Promise.all([
      withCounts([farm]),
      ids.length > 0 ? store.products.find({ _id: { $in: ids }, farmId: farm._id }) : [],
    ]);
    return { ...counted, favouriteIds: inOrder(ids, own).map(({ _id }) => String(_id)) };
  }

  async function refuseForeign(user, favouriteIds) {
    const own = await store.products.find({ _id: { $in: favouriteIds }, farmId: user._id });
    if (own.length < favouriteIds.length) {
      throw invalidField('favouriteIds', 'Choose products of your own farm');
    }
  }

  return {
    async listShop() {
      const farms = await withCounts(await store.farms.find({}, { sort: { name: 1 } }));
      const selling = farms.filter((farm) => farm.products > 0);
      const ids = selling.map(({ _id }) => _id);
      const [off, shown] = await Promise.all([switchedOff(store, ids), photos.listShown(ids)]);
      const open = selling.filter(({ _id }) => !off.has(String(_id)));
      return open.map((farm) => ({ ...farm, photos: shown.get(String(farm._id)) ?? [] }));
    },

    async getFromShop(id) {
      const farm = await store.farms.findOne({ _id: id });
      const found = farm && (await withCounts([farm]))[0];
      if (!found || found.products === 0 || (await switchedOff(store, [farm._id])).size > 0) {
        throw notFound('The farm');
      }
      const ids = farm.favourites ?? [];
      const [shown, inShop] = await Promise.all([
        photos.listShown([farm._id]),
        products.getManyFromShop(ids),
      ]);
      return { ...found, photos: shown.get(String(farm._id)) ?? [], favourites: inOrder(ids, inShop) };
    },

    async getOwn(user) {
      const farm = await store.farms.findOne({ _id: user._id });
      return farm && forOwner(farm);
    },

    async save(user, { name, story, town, postalCode, pin, headline, favouriteIds }) {
      const { name: place, lat, lng } = locate({ name: town, postalCode, pin }, FIELDS);
      if (favouriteIds?.length > 0) await refuseForeign(user, favouriteIds);
      const farm = {
        name,
        story,
        town: place,
        postalCode,
        lat,
        lng,
        ...(headline !== undefined && { headline }),
        ...(favouriteIds && { favourites: favouriteIds }),
      };
      const change = () => store.farms.update({ _id: user._id }, { $set: farm });
      const saved =
        (await change()) ??
        (await store.farms.insert({ _id: user._id, ...farm }).catch((error) => {
          if (isDuplicate(error)) return change();
          throw error;
        }));
      return forOwner(saved);
    },
  };
}
