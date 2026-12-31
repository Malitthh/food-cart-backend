import { conflict, notFound } from '../errors.js';
import { MAX_STOCK, statusAfterEdit } from '../rules/products.js';
import { contains, findPage } from './lists.js';

const SORTS = Object.freeze({
  name: { name: 1 },
  price: { priceCents: 1 },
  '-price': { priceCents: -1 },
  popular: { sold: -1 },
});

export const LOW_STOCK = Object.freeze({ $expr: { $lte: ['$stock', '$lowStockAt'] } });

/** The catalogue: the shop, a supplier's own products, and the review by staff. */
export function createProductService({ store, clock }) {
  async function withSuppliers(products) {
    const ids = [...new Set(products.map((product) => String(product.supplierId)))];
    const suppliers = await store.users.find({ _id: { $in: ids } });
    const names = new Map(suppliers.map((user) => [String(user._id), user.name]));
    return products.map((product) => {
      const id = String(product.supplierId);
      return { ...product, supplier: { id, name: names.get(id) ?? 'Former supplier' } };
    });
  }
  const withSupplier = async (product) => (await withSuppliers([product]))[0];

  async function list(filter, { page, pageSize, sort = { name: 1 } }) {
    const result = await findPage(store.products, filter, { page, pageSize, sort });
    return { ...result, rows: await withSuppliers(result.rows) };
  }

  const search = (q) => (q ? { name: contains(q) } : {});
  const inStatus = (status) => (status ? { status } : {});

  /** Limits are part of the search, so two changes at once can never push the stock below zero. */
  async function changeStock(scope, { change, reason }, user) {
    const allowed = { $gte: Math.max(0, -change), $lte: Math.min(MAX_STOCK, MAX_STOCK - change) };
    const product = await store.transaction(async (tx) => {
      const changed = await tx.products.update({ ...scope, stock: allowed }, { $inc: { stock: change } });
      if (!changed) return null;
      const entry = {
        productId: changed._id,
        change,
        reason,
        stockAfter: changed.stock,
        by: user._id,
        at: clock(),
      };
      await tx.stockChanges.insert(entry);
      return changed;
    });
    if (product) return withSupplier(product);
    const existing = await store.products.findOne(scope);
    if (!existing) throw notFound('The product');
    throw conflict(`The stock is ${existing.stock}. After a change it must be from 0 to ${MAX_STOCK}.`);
  }

  /** Changes the status only if it is still one of `from`; otherwise says why not. */
  async function review(id, from, changes) {
    const product = await store.products.update({ _id: id, status: { $in: from } }, { $set: changes });
    if (product) return withSupplier(product);
    if (!(await store.products.findOne({ _id: id }))) throw notFound('The product');
    throw conflict(`The product is already ${changes.status}.`);
  }

  return {
    listShop: ({ q, category, sort, inStock, page, pageSize }) =>
      list(
        {
          status: 'approved',
          ...search(q),
          ...(category && { category }),
          ...(inStock && { stock: { $gt: 0 } }),
        },
        { page, pageSize, sort: SORTS[sort] },
      ),

    async getFromShop(id) {
      const product = await store.products.findOne({ _id: id, status: 'approved' });
      if (!product) throw notFound('The product');
      return withSupplier(product);
    },

    getManyFromShop: async (ids) =>
      withSuppliers(await store.products.find({ _id: { $in: ids }, status: 'approved' })),

    listOwn: (user, { q, status, ...paging }) =>
      list({ supplierId: user._id, ...search(q), ...inStatus(status) }, paging),

    async create(user, input) {
      const start = {
        status: 'draft',
        rejectionReason: '',
        sold: 0,
        ratingSum: 0,
        ratingCount: 0,
        supplierId: user._id,
        createdAt: clock(),
      };
      return withSupplier(await store.products.insert({ ...input, ...start }));
    },

    async edit(user, id, changes) {
      const product = await store.products.findOne({ _id: id, supplierId: user._id });
      if (!product) throw notFound('The product');
      const status = statusAfterEdit(product, changes);
      const edited = await store.products.update(
        { _id: id, supplierId: user._id, status: product.status },
        { $set: { ...changes, status, rejectionReason: '' } },
      );
      if (!edited) throw conflict('Staff reviewed this product a moment ago. Load it again.');
      return withSupplier(edited);
    },

    async remove(user, id) {
      const own = { _id: id, supplierId: user._id };
      if (await store.products.remove({ ...own, status: { $in: ['draft', 'rejected'] } })) return;
      if (!(await store.products.findOne(own))) throw notFound('The product');
      throw conflict('An approved product cannot be deleted.');
    },

    changeOwnStock: (user, id, input) => changeStock({ _id: id, supplierId: user._id }, input, user),
    changeAnyStock: (user, id, input) => changeStock({ _id: id }, input, user),

    listAll: ({ q, status, lowStock, ...paging }) =>
      list({ ...search(q), ...inStatus(status), ...(lowStock && LOW_STOCK) }, paging),

    approve: (id) => review(id, ['draft', 'rejected'], { status: 'approved', rejectionReason: '' }),
    reject: (id, reason) =>
      review(id, ['draft', 'approved'], { status: 'rejected', rejectionReason: reason }),
  };
}
