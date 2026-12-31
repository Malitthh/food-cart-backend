import { describe, expect, it } from 'vitest';
import { warehouseInput } from '../support/data.js';
import { COAST, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const warehouses = () => shop.services.warehouses;
const HOME = { city: 'New Farm', postalCode: '4005' };
const LAST_TIME = { day: '2026-05-05', window: '14-17' };

/** Customers live next to Brisbane. The Gold Coast warehouse is the next one. */
async function twoCities({ here, there }) {
  const coast = await shop.warehouse(COAST);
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
    const { product, customer } = await twoCities({ here: 2, there: 10 });
    const { ways, missing, goodsCents, plusCents } = await quote(customer, product, 5);
    const [next, transfer] = ways;
    expect(missing).toMatchObject([{ wanted: 5, here: 2 }]);
    expect([next.kind, transfer.kind]).toEqual(['next', 'transfer']);
    expect(next.km).toBeGreaterThan(transfer.km);
    expect(next.deliveryCents).toBeGreaterThan(transfer.deliveryCents);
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
    const { way, order } = await buyBy(index, await twoCities({ here: 2, there: 10 }));
    expect([way.kind, order.totalCents]).toEqual([kind, way.totalCents]);
  });

  it('is asked again when the stock changed after the customer chose', async () => {
    const { coast, product, customer } = await twoCities({ here: 2, there: 10 });
    const [next] = (await quote(customer, product, 5)).ways;
    await shop.count(product, -8, coast);
    await shop.count(product, 3);
    const work = shop.buy(customer, [[product, 5]], { way: choose(next), delivery: LAST_TIME });
    expect(await refusal(work)).toEqual(['WAY_CHANGED']);
  });
});

describe('R12 goods on the way for an order', () => {
  async function ordered() {
    const cities = await twoCities({ here: 2, there: 10 });
    const { order } = await buyBy(1, cities);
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
    await transfers.send(idOf(transfer));
    const items = shop.linesOf([[product, 3]]);
    await transfers.receive(await shop.as('employee'), idOf(transfer), { items });
    expect((await shop.planRun([order])).run.status).toBe('planned');
  });

  it('cannot be cancelled by staff while a customer waits for them', async () => {
    const { transfer, order } = await ordered();
    await expect(shop.services.transfers.cancel(idOf(transfer))).rejects.toThrow(order.number);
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
    expect(await refusal(warehouses().create(warehouseInput({ name: 'Brisbane North' })))).toEqual([
      'CONFLICT',
    ]);
  });

  it('keeps the last one open, also when two close in overlapping calls', async () => {
    const close = (warehouse) => warehouses().edit(idOf(warehouse), { active: false });
    expect(await refusal(close(shop.home))).toEqual(['VALIDATION', 'active']);
    const coast = await shop.warehouse(COAST);
    expect(await together(close(shop.home), close(coast))).toEqual(['VALIDATION', 'ok']);
    expect(await warehouses().listOpen()).toHaveLength(1);
  });
});
