import { describe, expect, it } from 'vitest';
import { PLACES_PER_WINDOW } from '../../src/rules/space.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

// 9:30 on a Friday morning in Brisbane.
const shop = useShop();
const saturday = { day: '2026-05-02', window: '14-17' };

const listDays = () =>
  shop.services.delivery.list({ warehouse: { id: idOf(shop.home) }, km: 0, transferKm: null });
const placesOn = async ({ day, window }) =>
  (await listDays()).find((entry) => entry.day === day).windows.find((entry) => entry.window === window);

async function fill(product, delivery, count = PLACES_PER_WINDOW) {
  const customer = await shop.as('customer');
  const orders = [];
  for (let order = 0; order < count; order += 1) {
    orders.push(await shop.buy(customer, [[product, 1]], { delivery }));
  }
  return { customer, orders };
}

describe('R9 choosing a delivery time', () => {
  it('offers five days, and closes a window two hours before it starts', async () => {
    const days = await listDays();
    const dates = ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05'];
    expect(days.map(({ day }) => day)).toEqual(dates);
    expect(days[0].windows.map(({ window, open }) => [window, open])).toEqual([
      ['08-11', false],
      ['11-14', false],
      ['14-17', true],
      ['17-20', true],
    ]);
  });

  it('keeps the chosen time in the order', async () => {
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[await shop.sell(), 1]], { delivery: saturday });
    expect((await shop.orderNow(order)).delivery).toEqual(saturday);
  });

  it.each([
    ['closed today', { day: '2026-05-01', window: '11-14' }],
    ['yesterday', { day: '2026-04-30', window: '17-20' }],
    ['after the last day on the list', { day: '2026-05-06', window: '08-11' }],
  ])('refuses a time that is %s', async (_name, delivery) => {
    const product = await shop.sell({ stock: 5 });
    const work = shop.buy(await shop.as('customer'), [[product, 1]], { delivery });
    expect(await refusal(work)).toEqual(['VALIDATION', 'delivery']);
    expect(await shop.stockOf(product)).toBe(5);
  });

  it('answers a repeated order even after its time has closed', async () => {
    const basket = [[await shop.sell(), 1]];
    const customer = await shop.as('customer');
    const sent = { key: 'my-order-1', delivery: { day: '2026-05-01', window: '14-17' } };
    const first = await shop.checkout(customer, basket, sent);
    shop.time.now = new Date('2026-05-01T13:00:00+10:00');
    const second = await shop.checkout(customer, basket, sent);
    expect([first.created, second.created, idOf(second.order)]).toEqual([true, false, idOf(first.order)]);
  });

  it('refuses the same key with another delivery time', async () => {
    const basket = [[await shop.sell(), 1]];
    const customer = await shop.as('customer');
    await shop.buy(customer, basket, { key: 'my-order-1', delivery: saturday });
    const other = { key: 'my-order-1', delivery: { ...saturday, window: '17-20' } };
    expect(await refusal(shop.buy(customer, basket, other))).toEqual(['ORDER_EXISTS']);
  });
});

describe('R9 no more orders than we can bring', () => {
  it('gives the last place to one of two calls that overlap, and takes no stock from the other', async () => {
    const product = await shop.sell({ stock: 30 });
    await fill(product, saturday, PLACES_PER_WINDOW - 1);
    const buyers = [await shop.as('customer'), await shop.as('customer')];
    const answers = await together(
      ...buyers.map((buyer) => shop.buy(buyer, [[product, 1]], { delivery: saturday })),
    );
    expect(answers).toEqual(['SLOT_FULL', 'ok']);
    expect(await shop.stockOf(product)).toBe(30 - PLACES_PER_WINDOW);
    expect(await placesOn(saturday)).toEqual({ window: '14-17', left: 0, open: false });
  });

  it('takes no place when the stock is too low', async () => {
    const product = await shop.sell({ stock: 0 });
    const work = shop.buy(await shop.as('customer'), [[product, 1]], { delivery: saturday });
    expect(await refusal(work)).toEqual(['OUT_OF_STOCK']);
    expect(await shop.store.deliverySlots.count({ taken: { $gt: 0 } })).toBe(0);
  });

  it('says how many places are left only when there are few', async () => {
    const product = await shop.sell();
    const seen = [(await placesOn(saturday)).left];
    for (const count of [PLACES_PER_WINDOW - 3, 1]) {
      await fill(product, saturday, count);
      seen.push((await placesOn(saturday)).left);
    }
    expect(seen).toEqual([3, 3, 2]);
  });

  it('gives the place back when an order is cancelled', async () => {
    const product = await shop.sell();
    const { customer, orders } = await fill(product, saturday);
    await shop.services.orders.cancelOwn(customer, idOf(orders[0]));
    expect(await placesOn(saturday)).toEqual({ window: '14-17', left: 1, open: true });
    await shop.buy(customer, [[product, 1]], { delivery: saturday });
  });

  it('lets staff see the orders of one delivery day', async () => {
    const product = await shop.sell();
    const { orders } = await fill(product, saturday, 1);
    await fill(product, { day: '2026-05-03', window: '08-11' }, 1);
    const { rows } = await shop.services.orders.listAll(await shop.as('admin'), {
      ...PAGE,
      day: '2026-05-02',
    });
    expect(rows.map(idOf)).toEqual(orders.map(idOf));
  });
});
