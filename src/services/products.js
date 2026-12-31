import { conflict, invalidField, notFound } from '../errors.js';
import { bulkOffer, shopPrice } from '../rules/prices.js';
import { statusAfterEdit } from '../rules/products.js';
import { contains, findPage } from './lists.js';

const SORTS = Object.freeze({
  name: { name: 1 },
  price: { priceCents: 1 },
  '-price': { priceCents: -1 },
  popular: { sold: -1 },
});

/** The farmer sends what the farmer wants to get. The prices in the shop follow from it. */
function withPrices(input, farmCents) {
  if (input.bulk && input.bulk.farmCents >= farmCents) {
    throw invalidField('bulk.farmCents', 'The price for many must be lower than the price for one');
  }
  return {
    ...input,
    ...('farmCents' in input && { priceCents: shopPrice(farmCents) }),
    ...('bulk' in input && { bulk: bulkOffer(input.bulk) }),
  };
}

/** The catalogue: the shop, a farmer's own products, and the review by staff. */
export function createProductService({ store, shelves, clock }) {
  async function withFarms(products) {
    const ids = [...new Set(products.map((product) => String(product.farmId)))];
    const farms = new Map(
      (await store.farms.find({ _id: { $in: ids } })).map((farm) => [String(farm._id), farm]),
    );
    return products.map((product) => {
      const id = String(product.farmId);
      const { name, town } = farms.get(id);
      return { ...product, farm: { id, name, town } };
    });
  }
  const withFarm = async (product) => (await withFarms([product]))[0];

  async function list(filter, { page, pageSize, sort = { name: 1 } }) {
    const result = await findPage(store.products, filter, { page, pageSize, sort });
    return { ...result, rows: await withFarms(result.rows) };
  }

  const search = (q) => (q ? { name: contains(q) } : {});
  const inStatus = (status) => (status ? { status } : {});

  /** `here` is the stock of the warehouse that serves this customer. */
  async function withHere(products, warehouseId) {
    if (!warehouseId) return products;
    const stockOf = await shelves.read(products.map(({ _id }) => _id));
    return products.map((product) => ({ ...product, here: stockOf(warehouseId, product._id) }));
  }

  /** A filter for what can be bought. With a warehouse it means: what can be bought there. */
  async function inStockAt(warehouseId) {
    if (!warehouseId) return { stock: { $gt: 0 } };
    const full = await store.shelves.find({ warehouseId, quantity: { $gt: 0 } });
    return { _id: { $in: full.map(({ productId }) => productId) } };
  }

  /** Changes the status only if it is still one of `from`; otherwise says why not. */
  async function review(id, from, changes) {
    const product = await store.products.update({ _id: id, status: { $in: from } }, { $set: changes });
    if (product) return withFarm(product);
    if (!(await store.products.findOne({ _id: id }))) throw notFound('The product');
    throw conflict(`The product is already ${changes.status}.`);
  }

  return {
    async listShop({ q, category, farm, sort, inStock, at, page, pageSize }) {
      const filter = {
        status: 'approved',
        ...search(q),
        ...(category && { category }),
        ...(farm && { farmId: farm }),
        ...(inStock && (await inStockAt(at))),
      };
      const found = await list(filter, { page, pageSize, sort: SORTS[sort] });
      return { ...found, rows: await withHere(found.rows, at) };
    },

    async getFromShop(id, at) {
      const product = await store.products.findOne({ _id: id, status: 'approved' });
      if (!product) throw notFound('The product');
      return (await withHere([await withFarm(product)], at))[0];
    },

    /** What the shop sells of each food, for the menus. @returns {Promise<Map<string, any[]>>} */
    async listByFood(foods, at) {
      const found = await store.products.find({ status: 'approved', food: { $in: [...new Set(foods)] } });
      return Map.groupBy(await withHere(await withFarms(found), at), ({ food }) => food);
    },

    getManyFromShop: async (ids) =>
      withFarms(await store.products.find({ _id: { $in: ids }, status: 'approved' })),

    listOwn: (user, { q, status, ...paging }) =>
      list({ farmId: user._id, ...search(q), ...inStatus(status) }, paging),

    async getOwn(user, id) {
      const product = await store.products.findOne({ _id: id, farmId: user._id });
      if (!product) throw notFound('The product');
      return withFarm(product);
    },

    async create(user, input) {
      // Without a farm the customer cannot see where the food comes from.
      if (!(await store.farms.findOne({ _id: user._id }))) throw conflict('Tell us about your farm first.');
      const start = {
        status: 'draft',
        rejectionReason: '',
        stock: 0,
        sold: 0,
        ratingSum: 0,
        ratingCount: 0,
        farmId: user._id,
        createdAt: clock(),
      };
      return withFarm(await store.products.insert({ ...withPrices(input, input.farmCents), ...start }));
    },

    async edit(user, id, changes) {
      const product = await store.products.findOne({ _id: id, farmId: user._id });
      if (!product) throw notFound('The product');
      const farmCents = changes.farmCents ?? product.farmCents;
      // The old bulk offer must still be cheaper than a new normal price.
      withPrices({ bulk: product.bulk, ...changes }, farmCents);
      const priced = withPrices(changes, farmCents);
      const status = statusAfterEdit(product, priced);
      const edited = await store.transaction(async (tx) => {
        const saved = await tx.products.update(
          { _id: id, farmId: user._id, status: product.status },
          { $set: { ...priced, status, rejectionReason: '' } },
        );
        if (!saved) throw conflict('Staff reviewed this product a moment ago. Load it again.');
        if ('lowStockAt' in changes) await shelves.watchFrom(tx, id, changes.lowStockAt);
        return saved;
      });
      return withFarm(edited);
    },

    async remove(user, id) {
      const own = { _id: id, farmId: user._id };
      const mayGo = { ...own, stock: 0, status: { $in: ['draft', 'rejected'] } };
      if (await store.products.remove(mayGo)) return;
      if (!(await store.products.findOne(own))) throw notFound('The product');
      throw conflict('A product that is for sale, or still in a warehouse, cannot be deleted.');
    },

    async getAny(id) {
      const product = await store.products.findOne({ _id: id });
      if (!product) throw notFound('The product');
      return withFarm(product);
    },
    listAll: ({ q, status, ...paging }) => list({ ...search(q), ...inStatus(status) }, paging),

    approve: (id) => review(id, ['draft', 'rejected'], { status: 'approved', rejectionReason: '' }),
    reject: (id, reason) =>
      review(id, ['draft', 'approved'], { status: 'rejected', rejectionReason: reason }),
  };
}
