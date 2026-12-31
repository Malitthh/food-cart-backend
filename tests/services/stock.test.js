import { describe, expect, it } from 'vitest';
import { addDays, dayOf } from '../../src/rules/days.js';
import { COAST, PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const transfers = () => shop.services.transfers;
const one = (product, quantity) => shop.linesOf([[product, quantity]]);
const TOMORROW = '2026-05-02';

describe('R12 staff move stock', () => {
  /** Ten lie in Brisbane, and some of them shall go to the Gold Coast. */
  async function prepared() {
    const product = await shop.sell({ stock: 10 });
    const to = await shop.warehouse(COAST);
    const employee = await shop.as('employee');
    const plan = (quantity = 6) =>
      transfers().plan({ fromId: idOf(shop.home), toId: idOf(to), items: one(product, quantity) });
    const receive = (transfer, items) => transfers().receive(employee, idOf(transfer), { items });
    const lying = async () => [await shop.shelfOf(product), await shop.shelfOf(product, to)];
    return { product, plan, receive, lying };
  }

  it('takes it from the shelf at once, so nobody sells it while the truck is loaded', async () => {
    const { plan, lying } = await prepared();
    await plan();
    expect(await lying()).toEqual([4, 0]);
  });

  it('puts it back when the transfer is cancelled, but not once the truck has left', async () => {
    const { plan, lying } = await prepared();
    await transfers().cancel(idOf(await plan()));
    expect(await lying()).toEqual([10, 0]);
    const second = await plan();
    await transfers().send(idOf(second));
    expect(await refusal(transfers().cancel(idOf(second)))).toEqual(['CONFLICT']);
  });

  it('writes down what got lost on the way', async () => {
    const { product, plan, receive, lying } = await prepared();
    const transfer = await plan();
    await transfers().send(idOf(transfer));
    const { status, items } = await receive(transfer, one(product, 5));
    expect([status, items[0].quantity, items[0].received, await lying()]).toEqual(['received', 6, 5, [4, 5]]);
  });

  it('wants every product counted, also the one that did not arrive', async () => {
    const { product, plan, receive, lying } = await prepared();
    const other = await shop.sell({ name: 'Other' });
    const transfer = await plan();
    await transfers().send(idOf(transfer));
    for (const wrong of [one(other, 6), [...one(product, 6), ...one(other, 1)], one(product, 7)]) {
      expect(await refusal(receive(transfer, wrong))).toEqual(['VALIDATION', 'items']);
    }
    await receive(transfer, one(product, 0));
    expect(await lying()).toEqual([4, 0]);
  });

  it('refuses more than there is, and a trip to the same building', async () => {
    const { product, plan, lying } = await prepared();
    expect(await refusal(plan(11))).toEqual(['CONFLICT']);
    const id = idOf(shop.home);
    const same = transfers().plan({ fromId: id, toId: id, items: one(product, 1) });
    expect(await refusal(same)).toEqual(['VALIDATION', 'toId']);
    expect(await lying()).toEqual([10, 0]);
  });
});

describe('R12 a farmer brings stock', () => {
  async function announced(quantity = 30, day = TOMORROW) {
    const farmer = await shop.farmer();
    const product = await shop.sell({ stock: 0 }, farmer);
    const delivery = { warehouseId: idOf(shop.home), day, items: one(product, quantity) };
    return { farmer, product, delivery: await transfers().announce(farmer, delivery) };
  }

  it('and it counts only when staff have counted it, once', async () => {
    const { product, delivery } = await announced();
    const employee = await shop.as('employee');
    expect(await shop.stockOf(product)).toBe(0);
    const receive = () => transfers().receive(employee, idOf(delivery), { items: one(product, 28) });
    expect(await together(receive(), receive())).toEqual(['CONFLICT', 'ok']);
    expect(await shop.stockOf(product)).toBe(28);
  });

  it.each([
    ['today', 0, true],
    ['yesterday', -1, false],
    ['60 days ahead', 60, true],
    ['61 days ahead', 61, false],
  ])('%s: accepted %s', async (_name, days, isFine) => {
    const work = announced(1, addDays(dayOf(shop.time.now), days));
    const answer = isFine ? (await work).delivery.status : await refusal(work);
    expect(answer).toEqual(isFine ? 'on-the-way' : ['VALIDATION', 'day']);
  });

  it('and only that farmer sees and cancels it', async () => {
    const { farmer, delivery } = await announced();
    const other = await shop.farmer();
    const query = { ...PAGE, 'from.id': other._id };
    expect((await transfers().list(PAGE, query)).rows).toEqual([]);
    expect(await refusal(transfers().cancelOwn(other, idOf(delivery)))).toEqual(['NOT_FOUND']);
    expect((await transfers().cancelOwn(farmer, idOf(delivery))).status).toBe('cancelled');
  });
});

describe('R12 watching the shelves', () => {
  it('shows staff what is low, what is empty and what is coming', async () => {
    const farmer = await shop.farmer();
    await shop.sell({ name: 'Low', stock: 3 }, farmer);
    const empty = await shop.sell({ name: 'Empty', stock: 1 }, farmer);
    await shop.sell({ name: 'Full', stock: 50 }, farmer);
    await shop.count(empty, -1);
    const delivery = { warehouseId: idOf(shop.home), day: TOMORROW, items: one(empty, 20) };
    await transfers().announce(farmer, delivery);
    const find = async (query) =>
      (await shop.services.shelves.list({ ...PAGE, ...query })).rows.map(({ product, coming }) => [
        product.name,
        coming,
      ]);

    expect(await find({ state: 'low' })).toEqual([
      ['Empty', 20],
      ['Low', 0],
    ]);
    expect(await find({ state: 'empty' })).toEqual([['Empty', 20]]);
    expect(await find({ q: 'low' })).toEqual([['Low', 0]]);
    const [watched] = await shop.services.warehouses.watchAll();
    expect(watched).toMatchObject({ products: 3, units: 53, low: 2, empty: 1, coming: 1 });
  });

  it('follows the farmer who changes the limit', async () => {
    const farmer = await shop.farmer();
    await shop.sell({ name: 'At the limit', stock: 5, lowStockAt: 5 }, farmer);
    const other = await shop.sell({ name: 'Above the limit', stock: 6, lowStockAt: 5 }, farmer);
    const low = async () => (await shop.services.shelves.list({ ...PAGE, state: 'low' })).total;
    expect(await low()).toBe(1);
    await shop.services.products.edit(farmer, idOf(other), { lowStockAt: 6 });
    expect(await low()).toBe(2);
  });
});
