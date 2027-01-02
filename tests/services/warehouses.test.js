import { describe, expect, it } from 'vitest';
import { addressInput } from '../support/data.js';
import { COAST, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const warehouses = () => shop.services.warehouses;
const HOME = { city: 'New Farm', postalCode: '4005' };
const LAST_TIME = { day: '2026-05-05', window: '14-17' };

const SUBURB = { name: 'North Side', town: 'Chermside', postalCode: '4032' };
/** Customers live next to Brisbane. The other store is on the Gold Coast, which is too far for a home. */
async function twoCities({ here, there, other = COAST }) {
  const coast = await shop.warehouse(other);
  const product = await shop.sell({ stock: here });
  if (there > 0) await shop.count(product, there, coast);
  const customer = await shop.as('customer');
  const lying = async () => [await shop.shelfOf(product), await shop.shelfOf(product, coast)];
  return { coast, product, customer, lying };
}
const quote = async (buyer, product, quantity) =>
  shop.services.orders.quote(await shop.fresh(buyer), {
    items: shop.linesOf([[product, quantity]]),
    to: HOME,
  });
const choose = ({ kind, warehouse, from }) => ({
  kind,
  warehouseId: String(warehouse.id),
  fromId: from ? String(from.id) : null,
});
/** Buys five by the first or second way of the quote. */
async function buyBy(index, { customer, product }) {
  const way = (await quote(customer, product, 5)).ways[index];
  const order = await shop.buy(customer, [[product, 5]], { way: choose(way), delivery: LAST_TIME });
  return { way, order };
}

describe('R12 which warehouse brings the food', () => {
  it('is the nearest one when it has everything', async () => {
    const { product, customer } = await twoCities({ here: 10, there: 10 });
    const { ways, missing } = await quote(customer, product, 3);
    expect([ways.map(({ kind }) => kind), missing]).toEqual([['near'], []]);
  });

  it('is not another one without a question, and then nothing is taken', async () => {
    const { product, customer, lying } = await twoCities({ here: 2, there: 10 });
    const { code, details } = await shop.buy(customer, [[product, 5]]).catch((error) => error);
    expect([code, details.items]).toMatchObject(['OUT_OF_STOCK', [{ available: 2 }]]);
    expect(await lying()).toEqual([2, 10]);
  });

  it('may be the next one, or a transfer, each with its own price and first day', async () => {
    const { product, customer } = await twoCities({ here: 2, there: 10, other: SUBURB });
    const { ways, missing, goodsCents, plusCents } = await quote(customer, product, 5);
    const [next, transfer] = ways;
    expect(missing).toMatchObject([{ wanted: 5, here: 2 }]);
    expect([next.kind, transfer.kind]).toEqual(['next', 'transfer']);
    expect(next.km).toBeGreaterThan(transfer.km);
    expect([next.transferCents, transfer.transferCents > 0]).toEqual([0, true]);
    for (const way of ways) {
      expect(way.totalCents).toBe(goodsCents + way.deliveryCents + way.transferCents + plusCents);
    }
    const firstDay = (way) => way.days.find(({ windows }) => windows.some(({ open }) => open)).day;
    expect(firstDay(transfer) > firstDay(next)).toBe(true);
  });

  it.each([
    ['next', 0],
    ['transfer', 1],
  ])('costs in the order what the quote said, for the way %s', async (kind, index) => {
    const { way, order } = await buyBy(index, await twoCities({ here: 2, there: 10, other: SUBURB }));
    expect([way.kind, order.totalCents]).toEqual([kind, way.totalCents]);
  });

  it('is asked again when the stock changed after the customer chose', async () => {
    const { coast, product, customer } = await twoCities({ here: 2, there: 10, other: SUBURB });
    const [next] = (await quote(customer, product, 5)).ways;
    await shop.count(product, -8, coast);
    await shop.count(product, 3);
    const work = shop.buy(customer, [[product, 5]], { way: choose(next), delivery: LAST_TIME });
    expect(await refusal(work)).toEqual(['WAY_CHANGED']);
  });
});

describe('R12 how far a store comes', () => {
  const FAR = { city: 'Ipswich', postalCode: '4305' };
  const ask = (buyer, product, quantity) =>
    shop.services.orders.quote(buyer, { items: shop.linesOf([[product, quantity]]), to: FAR });

  it('is near for a home, and further for a large order of a restaurant, which pays each km', async () => {
    const product = await shop.sell({ farmCents: 25_00, stock: 50 });
    const [customer, restaurant] = [await shop.as('customer'), await shop.restaurant()];
    expect(await ask(customer, product, 20)).toMatchObject({ problem: 'TOO_FAR', ways: [] });
    expect(await ask(restaurant, product, 9)).toMatchObject({ problem: 'TOO_SMALL_FOR_FAR', ways: [] });
    const { problem, ways } = await ask(restaurant, product, 10);
    expect([problem, ways.length]).toEqual([null, 1]);
    expect(ways[0].deliveryCents).toBe((ways[0].km - 20) * 1_00);
    const address = addressInput(FAR);
    expect(await refusal(shop.buy(customer, [[product, 20]], { address }))).toEqual(['NO_DELIVERY']);
    expect(await refusal(shop.buy(restaurant, [[product, 9]], { address }))).toEqual(['NO_DELIVERY']);
    expect((await shop.buy(restaurant, [[product, 10]], { address })).km).toBe(ways[0].km);
  });
});

describe('R12 food that is missing', () => {
  it('comes with others of its kind that are here, the same food first and then the nearest price', async () => {
    const { product, customer } = await twoCities({ here: 1, there: 10 });
    const more = (name, changes) => shop.sell({ name, stock: 9, ...changes });
    await more('Red Apple', { farmCents: 9_00 });
    await more('Green Pear', { farmCents: 5_00 });
    await more('Few Plums', { stock: 2 });
    await more('White Rice', { category: 'grains-flour' });
    const { missing } = await quote(customer, product, 5);
    expect(missing).toHaveLength(1);
    expect(missing[0].similar.map(({ name, priceCents }) => [name, priceCents])).toEqual([
      ['Green Pear', 6_00],
      ['Red Apple', 10_80],
    ]);
  });
});

describe('R12 goods on the way for an order', () => {
  async function ordered() {
    const cities = await twoCities({ here: 2, there: 10 });
    const { order } = await buyBy(0, cities);
    const [transfer] = await shop.store.transfers.find();
    return { ...cities, order, transfer };
  }

  it('are only what is missing, and the order waits for them', async () => {
    const { product, order, transfer, lying } = await ordered();
    expect([transfer.status, transfer.items[0].quantity]).toEqual(['planned', 3]);
    expect(await lying()).toEqual([0, 7]);

    await shop.advance(order, 'processing');
    expect(await refusal(shop.planRun([order]))).toEqual(['CONFLICT']);
    const { transfers } = shop.services;
    const admin = await shop.as('admin');
    await transfers.send(admin, idOf(transfer));
    const items = shop.linesOf([[product, 3]]);
    await transfers.receive(admin, idOf(transfer), { items });
    expect((await shop.planRun([order])).run.status).toBe('planned');
  });

  it('pay the store that sends them, next to the one that packs', async () => {
    const { product, coast, order, transfer } = await ordered();
    const admin = await shop.as('admin');
    const { transfers, payouts } = shop.services;
    await transfers.send(admin, idOf(transfer));
    await transfers.receive(admin, idOf(transfer), { items: shop.linesOf([[product, 3]]) });
    shop.time.now = new Date('2026-05-05T10:00:00+10:00');
    await shop.advance(order, 'processing', 'shipped', 'delivered');
    const stores = (await payouts.list()).filter(({ payee }) => payee.kind === 'store');
    const paid = Object.fromEntries(stores.map(({ payee, payCents }) => [payee.id, payCents]));
    expect(paid).toEqual({ [idOf(shop.home)]: order.storeCents, [idOf(coast)]: order.transferCents });
  });

  it('cannot be cancelled by staff while a customer waits for them', async () => {
    const { transfer, order } = await ordered();
    const work = shop.services.transfers.cancel(await shop.as('admin'), idOf(transfer));
    await expect(work).rejects.toThrow(order.number);
  });

  it('go back to where they lie when the customer cancels', async () => {
    const { customer, order, lying } = await ordered();
    await shop.services.orders.cancelOwn(customer, idOf(order));
    expect(await lying()).toEqual([2, 10]);
  });
});

describe('R12 opening and closing a warehouse', () => {
  const nearest = async () =>
    (await warehouses().nearest({ city: 'Southport', postalCode: '4215' })).warehouse.name;

  it('sends customers to the nearest open one', async () => {
    const coast = await shop.warehouse(COAST);
    expect(await nearest()).toBe('Gold Coast');
    await warehouses().edit(idOf(coast), { active: false });
    expect(await nearest()).toBe('Brisbane');

    const farmer = await shop.farmer();
    const items = shop.linesOf([[await shop.sell({}, farmer), 1]]);
    const late = { warehouseId: idOf(coast), day: '2026-05-02', items };
    expect(await refusal(shop.services.transfers.announce(farmer, late))).toEqual(['CONFLICT']);
  });

  it('can be renamed, and each has its own name', async () => {
    await warehouses().edit(idOf(shop.home), { name: 'Brisbane North' });
    expect((await warehouses().listOpen()).map(({ name }) => name)).toEqual(['Brisbane North']);
    const coast = await shop.warehouse(COAST);
    const same = warehouses().edit(idOf(coast), { name: 'Brisbane North' });
    expect(await refusal(same)).toEqual(['CONFLICT']);
  });

  it('keeps the last one open, also when two close in overlapping calls', async () => {
    const close = (warehouse) => warehouses().edit(idOf(warehouse), { active: false });
    expect(await refusal(close(shop.home))).toEqual(['VALIDATION', 'active']);
    const coast = await shop.warehouse(COAST);
    expect(await together(close(shop.home), close(coast))).toEqual(['VALIDATION', 'ok']);
    expect(await warehouses().listOpen()).toHaveLength(1);
  });
});
