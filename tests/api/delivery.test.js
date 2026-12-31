import { describe, expect, it } from 'vitest';
import { PLACES_PER_WINDOW } from '../../src/rules/space.js';
import { useWorld } from '../support/use-world.js';

// 9:30 on a Friday morning in Brisbane.
const world = useWorld({ now: '2026-05-01T09:30:00+10:00' });
const saturday = { day: '2026-05-02', window: '14-17' };

const placesOn = async ({ day, window }) => {
  const { data: days } = await world.guest().get(`/delivery/slots?warehouseId=${world.home.id}`);
  return days.find((entry) => entry.day === day).windows.find((entry) => entry.window === window);
};

async function fill(product, delivery, count = PLACES_PER_WINDOW) {
  const customer = await world.as('customer');
  const answers = [];
  for (let order = 0; order < count; order += 1) {
    answers.push(await world.buy(customer, [[product, 1]], { delivery }));
  }
  expect(answers.map(({ status }) => status)).toEqual(Array(count).fill(201));
  return { customer, orders: answers.map(({ data }) => data) };
}

describe('R9 choosing a delivery time', () => {
  it('offers five days, and closes a window two hours before it starts', async () => {
    const { data: days } = await world.guest().get(`/delivery/slots?warehouseId=${world.home.id}`);

    expect(days.map(({ day }) => day)).toEqual([
      '2026-05-01',
      '2026-05-02',
      '2026-05-03',
      '2026-05-04',
      '2026-05-05',
    ]);
    expect(days[0].windows.map(({ window, open }) => [window, open])).toEqual([
      ['08-11', false],
      ['11-14', false],
      ['14-17', true],
      ['17-20', true],
    ]);
  });

  it('keeps the chosen time in the order', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const { data: order } = await world.buy(customer, [[product, 1]], { delivery: saturday });
    expect((await customer.get(`/orders/${order.id}`)).data.delivery).toEqual(saturday);
  });

  it.each([
    ['closed today', { day: '2026-05-01', window: '11-14' }],
    ['yesterday', { day: '2026-04-30', window: '17-20' }],
    ['after the last day on the list', { day: '2026-05-06', window: '08-11' }],
  ])('refuses a time that is %s', async (_name, delivery) => {
    const product = await world.sell({ stock: 5 });
    const { status, error } = await world.buy(await world.as('customer'), [[product, 1]], { delivery });
    expect(status).toBe(400);
    expect(error.fields).toEqual({ delivery: 'Choose a delivery time that is still open' });
    expect(await world.stockOf(product)).toBe(5);
  });

  it('answers a repeated order even after its time has closed', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const sent = { key: 'my-order-1', delivery: { day: '2026-05-01', window: '14-17' } };
    const first = await world.buy(customer, [[product, 1]], sent);

    world.time.now = new Date('2026-05-01T13:00:00+10:00');
    const second = await world.buy(customer, [[product, 1]], sent);

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.data.id).toBe(first.data.id);
  });

  it('refuses the same key with another delivery time', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    await world.buy(customer, [[product, 1]], { key: 'my-order-1', delivery: saturday });
    const other = { key: 'my-order-1', delivery: { ...saturday, window: '17-20' } };
    expect((await world.buy(customer, [[product, 1]], other)).error.code).toBe('ORDER_EXISTS');
  });
});

describe('R9 no more orders than we can bring', () => {
  it('gives the last place to exactly one of two buyers, and takes no stock from the other', async () => {
    const product = await world.sell({ stock: 20 });
    await fill(product, saturday, PLACES_PER_WINDOW - 1);
    const buyers = [await world.as('customer'), await world.as('customer')];

    const answers = await Promise.all(
      buyers.map((buyer) => world.buy(buyer, [[product, 1]], { delivery: saturday })),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(answers.find(({ status }) => status === 409).error.code).toBe('SLOT_FULL');
    expect(await world.stockOf(product)).toBe(20 - PLACES_PER_WINDOW);
    expect(await placesOn(saturday)).toEqual({ window: '14-17', left: 0, open: false });
  });

  it('takes no place when the stock is too low', async () => {
    const product = await world.sell({ stock: 0 });
    await world.buy(await world.as('customer'), [[product, 1]], { delivery: saturday });
    expect(await world.store.deliverySlots.count({ taken: { $gt: 0 } })).toBe(0);
  });

  it('says how many places are left only when there are few', async () => {
    const product = await world.sell();
    const seen = [(await placesOn(saturday)).left];
    await fill(product, saturday, PLACES_PER_WINDOW - 3);
    seen.push((await placesOn(saturday)).left);
    await fill(product, saturday, 1);
    seen.push((await placesOn(saturday)).left);
    expect(seen).toEqual([3, 3, 2]);
  });

  it('gives the place back when an order is cancelled', async () => {
    const product = await world.sell();
    const { customer, orders } = await fill(product, saturday);

    await customer.post(`/orders/${orders[0].id}/cancel`);

    expect(await placesOn(saturday)).toEqual({ window: '14-17', left: 1, open: true });
    expect((await world.buy(customer, [[product, 1]], { delivery: saturday })).status).toBe(201);
  });

  it('lets staff see the orders of one delivery day', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const { data: wanted } = await world.buy(customer, [[product, 1]], { delivery: saturday });
    await world.buy(customer, [[product, 1]], { delivery: { day: '2026-05-03', window: '08-11' } });

    const { data } = await (await world.as('employee')).get('/staff/orders?day=2026-05-02');

    expect(data.map(({ id }) => id)).toEqual([wanted.id]);
  });
});
