import { describe, expect, it } from 'vitest';
import * as input from '../../src/schemas/input.js';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { COAST, PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const products = () => shop.services.products;
const edit = (owner, product, changes) =>
  products().edit(owner, idOf(product), input.productChange.parse(changes));
const remove = (owner, product) => products().remove(owner, idOf(product));
/** The whole answer of the shop, for a query as a browser writes it. */
const search = (query = {}) => products().listShop(input.shopQuery.parse(query));
const find = async (query) => (await search(query)).rows.map(({ name }) => name);
const inShop = async (product) => (await find()).includes(product.name);

describe('R6 only approved products are in the shop', () => {
  it('shows a product after approval, and hides it again after a price change', async () => {
    const farmer = await shop.farmer();
    const product = await shop.draft(farmer);
    const states = [product.status, await inShop(product)];
    states.push((await products().approve(idOf(product))).status, await inShop(product));
    states.push((await edit(farmer, product, { farmCents: 1_000_00 })).status, await inShop(product));
    expect(states).toEqual(['draft', false, 'approved', true, 'draft', false]);
    expect(await refusal(products().getFromShop(idOf(product)))).toEqual(['NOT_FOUND']);
  });

  it('tells the farmer why a product was rejected, until it is edited', async () => {
    const farmer = await shop.farmer();
    const product = await shop.draft(farmer);
    await products().reject(idOf(product), 'The picture is wrong');
    const { rows } = await products().listOwn(farmer, { ...PAGE, status: 'rejected' });
    expect(rows.map(({ rejectionReason }) => rejectionReason)).toEqual(['The picture is wrong']);
    const fixed = await edit(farmer, product, { image: 'mango' });
    expect(fixed).toMatchObject({ status: 'draft', rejectionReason: '' });
  });

  it('refuses the same decision twice', async () => {
    const product = await shop.sell();
    expect(await refusal(products().approve(idOf(product)))).toEqual(['CONFLICT']);
    await products().reject(idOf(product), 'Out of season');
    expect(await refusal(products().reject(idOf(product), 'Out of season'))).toEqual(['CONFLICT']);
  });

  it('lets a farmer delete a draft, but not a product that is for sale', async () => {
    const farmer = await shop.farmer();
    const product = await shop.sell({ stock: 0 }, farmer);
    expect(await refusal(remove(farmer, product))).toEqual(['CONFLICT']);
    await products().reject(idOf(product), 'Out of season');
    await remove(farmer, product);
    expect(await refusal(remove(farmer, product))).toEqual(['NOT_FOUND']);
  });
});

describe('R6 finding a product', () => {
  async function stockTheShop() {
    await shop.sell({ name: 'Red Apple', farmCents: 300_00, stock: 9 });
    await shop.sell({ name: 'Green Apple', farmCents: 100_00, stock: 0 });
    return shop.sell({ name: 'Rice (5 kg)', farmCents: 200_00, category: 'grains-flour', stock: 3 });
  }

  it('filters by text, category, stock and farm', async () => {
    await stockTheShop();
    const theirs = await shop.sell({ name: 'Theirs' }, await shop.farmer({ name: 'Rangeview Orchard' }));
    expect(await find({ q: 'apple' })).toEqual(['Green Apple', 'Red Apple']);
    expect(await find({ q: 'apple', inStock: 'true' })).toEqual(['Red Apple']);
    expect(await find({ category: 'grains-flour' })).toEqual(['Rice (5 kg)']);
    expect(await find({ farm: String(theirs.farm.id) })).toEqual(['Theirs']);
    expect(await find({ farm: UNKNOWN_ID })).toEqual([]);
  });

  it('searches for special letters as they are typed', async () => {
    await stockTheShop();
    expect(await find({ q: '(5' })).toEqual(['Rice (5 kg)']);
    expect(await find({ q: '.*' })).toEqual([]);
  });

  it('sorts by name, price and popularity', async () => {
    const rice = await stockTheShop();
    await shop.buy(await shop.as('customer'), [[rice, 2]]);
    expect(await find()).toEqual(['Green Apple', 'Red Apple', 'Rice (5 kg)']);
    expect(await find({ sort: 'price' })).toEqual(['Green Apple', 'Rice (5 kg)', 'Red Apple']);
    expect(await find({ sort: '-price' })).toEqual(['Red Apple', 'Rice (5 kg)', 'Green Apple']);
    expect((await find({ sort: 'popular' }))[0]).toBe('Rice (5 kg)');
  });

  it('splits the list into pages without losing or repeating a product', async () => {
    for (let count = 0; count < 5; count += 1) await shop.sell({ name: 'Same Name' });
    const pages = [];
    for (const page of ['1', '2', '3', '4']) pages.push(await search({ pageSize: '2', page }));
    expect(pages.map(({ rows }) => rows.length)).toEqual([2, 2, 1, 0]);
    expect(new Set(pages.flatMap(({ rows }) => rows.map(idOf))).size).toBe(5);
    expect(pages[1]).toMatchObject({ page: 2, pageSize: 2, total: 5 });
  });

  it('counts only what lies in an open warehouse', async () => {
    const coast = await shop.warehouse(COAST);
    const product = await shop.sell({ stock: 0 });
    await shop.count(product, 30, coast);
    expect(await find({ inStock: 'true' })).toHaveLength(1);
    await shop.services.warehouses.edit(idOf(coast), { active: false });
    expect(await find({ inStock: 'true' })).toEqual([]);
    expect((await products().getFromShop(idOf(product))).stock).toBe(0);
  });
});

describe('R3 products of another farmer', () => {
  it('cannot be read, edited, delivered or deleted', async () => {
    const [owner, other] = [await shop.farmer(), await shop.farmer()];
    const product = await shop.draft(owner);
    const items = [{ productId: idOf(product), quantity: 5 }];
    const delivery = { warehouseId: idOf(shop.home), day: '2026-05-02', items };
    expect((await products().listOwn(other, PAGE)).rows).toEqual([]);
    expect(await refusal(products().getOwn(other, idOf(product)))).toEqual(['NOT_FOUND']);
    expect(await refusal(edit(other, product, { farmCents: 1_00 }))).toEqual(['NOT_FOUND']);
    expect(await refusal(shop.services.transfers.announce(other, delivery))).toEqual(['VALIDATION', 'items']);
    expect(await refusal(remove(other, product))).toEqual(['NOT_FOUND']);
    expect((await products().listOwn(owner, PAGE)).rows.map(idOf)).toEqual([idOf(product)]);
  });
});

describe('R3 a product that somebody still needs', () => {
  /** A price change takes the product out of the shop, and that used to be enough to delete it. */
  async function draftOf(stock) {
    const farmer = await shop.farmer();
    const product = await shop.sell({ stock }, farmer);
    return { product, farmer, toDraft: () => edit(farmer, product, { farmCents: 777 }) };
  }

  it('stays while an order can still give it back', async () => {
    const { product, farmer, toDraft } = await draftOf(5);
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[product, 5]]);
    await toDraft();
    expect(await refusal(remove(farmer, product))).toEqual(['CONFLICT']);
    await shop.services.orders.cancelOwn(customer, idOf(order));
    expect(await shop.shelfOf(product)).toBe(5);
  });

  it('stays while a truck carries it', async () => {
    const { product, farmer, toDraft } = await draftOf(7);
    const [fromId, toId] = [idOf(shop.home), idOf(await shop.warehouse(COAST))];
    await shop.services.transfers.plan(await shop.as('admin'), {
      fromId,
      toId,
      items: shop.linesOf([[product, 7]]),
    });
    await toDraft();
    expect(await refusal(remove(farmer, product))).toEqual(['CONFLICT']);
  });

  it('takes its empty shelves along', async () => {
    const { product, farmer, toDraft } = await draftOf(3);
    await shop.count(product, -3);
    await toDraft();
    await remove(farmer, product);
    expect(await shop.store.shelves.count()).toBe(0);
  });
});

describe('R1 stock changes by hand', () => {
  it('never go below zero, also when two calls overlap', async () => {
    const product = await shop.sell({ stock: 5 });
    const answers = await together(shop.count(product, -4), shop.count(product, -4));
    expect(answers).toEqual(['CONFLICT', 'ok']);
    expect([await shop.stockOf(product), await shop.shelfOf(product)]).toEqual([1, 1]);
  });

  it('keep who did it, where and why', async () => {
    const product = await shop.sell({ stock: 2 });
    const owner = await shop.as('store');
    const change = { warehouseId: idOf(shop.home), change: 8, reason: 'Found behind the door' };
    await shop.services.shelves.correct(owner, idOf(product), change);
    const [entry] = await shop.store.stockChanges.find({ change: 8 });
    expect(entry).toMatchObject({ reason: 'Found behind the door', stockAfter: 10 });
    const ids = [entry.productId, entry.warehouseId, entry.by].map(String);
    expect(ids).toEqual([product, shop.home, owner].map(idOf));
    const nowhere = shop.services.shelves.correct(owner, idOf(product), {
      ...change,
      warehouseId: UNKNOWN_ID,
    });
    expect(await refusal(nowhere)).toEqual(['NOT_FOUND']);
  });
});

describe('R17 what a farmer may write', () => {
  const problems = (schema, value) =>
    schema.safeParse(value).error?.issues.map(({ path, keys }) => keys?.[0] ?? path.join('.')) ?? [];

  it.each(['priceCents', 'stock', 'status', 'sold', 'farm', 'offer', 'photoId'])('is never %s', (field) => {
    expect(problems(input.newProduct, productInput({ [field]: 1 }))).toEqual([field]);
    expect(problems(input.productChange, { name: 'Fig', [field]: 1 })).toEqual([field]);
  });

  it('keeps the price for many below the price for one, also when only one of them changes', async () => {
    const farmer = await shop.farmer();
    const bulk = { from: 10, farmCents: 300 };
    expect(await refusal(shop.draft(farmer, { farmCents: 300, bulk }))).toEqual([
      'VALIDATION',
      'bulk.farmCents',
    ]);
    const product = await shop.draft(farmer, { farmCents: 301, bulk });
    expect(await refusal(edit(farmer, product, { farmCents: 300 }))).toEqual([
      'VALIDATION',
      'bulk.farmCents',
    ]);
    expect((await edit(farmer, product, { farmCents: 302 })).farmCents).toBe(302);
  });

  it('keeps the food and the size of its pack together', async () => {
    const farmer = await shop.farmer();
    const product = await shop.draft(farmer, { food: 'salmon', packAmount: 500 });
    for (const half of [{ packAmount: null }, { food: null }]) {
      expect((await refusal(edit(farmer, product, half)))[0]).toBe('VALIDATION');
    }
    expect((await edit(farmer, product, { packAmount: 400 })).packAmount).toBe(400);
    expect((await edit(farmer, product, { food: null, packAmount: null })).food).toBeNull();
  });
});
