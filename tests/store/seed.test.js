import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDemo } from '../../src/demo-data/seed.js';
import { ORDERS_PER_WINDOW, slotId, startsAt } from '../../src/rules/delivery.js';
import { totalsFor } from '../../src/rules/money.js';
import { cheapPasswords, openStore } from '../support/world.js';

const now = new Date('2026-05-20T04:00:00Z');
let store;
let orders;
beforeEach(async () => {
  store = await openStore();
  await seedDemo({ store, passwords: cheapPasswords, now });
  orders = await store.orders.find({}, { sort: { createdAt: 1 } });
});
afterEach(() => store.close());

describe('R7 the demo data tells a true story', () => {
  it('has orders that add up, all from the past', () => {
    for (const order of orders) {
      expect(order).toMatchObject(totalsFor(order.items));
      expect(order.history.at(-1).status).toBe(order.status);
      expect(order.createdAt.getTime()).toBeLessThan(now.getTime());
    }
  });

  it('counts as sold what was ordered and not cancelled', async () => {
    const lines = orders.filter((order) => order.status !== 'cancelled').flatMap((order) => order.items);
    for (const product of await store.products.find()) {
      const own = lines.filter((line) => String(line.productId) === String(product._id));
      expect(product.sold).toBe(own.reduce((sum, line) => sum + line.quantity, 0));
    }
  });

  it('keeps exactly the vehicles of shipped orders busy', async () => {
    const busy = (await store.vehicles.find({ status: 'on-delivery' })).map((vehicle) => vehicle.plate);
    const shipped = orders.filter((order) => order.status === 'shipped').map((order) => order.vehicle.plate);
    expect(shipped.sort()).toEqual(busy.sort());
  });

  it('shows every case a visitor should see', async () => {
    const forSale = { status: 'approved' };
    expect(await store.products.count({ ...forSale, stock: 0 })).toBe(1);
    expect(await store.products.count({ ...forSale, stock: { $gt: 0, $lte: 10 } })).toBe(1);
    expect(await store.products.count({ status: 'draft' })).toBe(1);
    expect(new Set(orders.map((order) => order.status)).size).toBe(5);
  });

  it('gives the next order the next number', async () => {
    const next = await store.counters.update({ _id: 'orders' }, { $inc: { value: 1 } });
    expect(orders.at(-1).number).toBe(`FC-${String(next.value - 1).padStart(6, '0')}`);
  });

  it('delivers every finished order inside the time that was chosen', () => {
    for (const order of orders.filter(({ status }) => status === 'delivered')) {
      const { at } = order.history.at(-1);
      const start = startsAt(order.delivery).getTime();
      expect(at.getTime()).toBeGreaterThanOrEqual(start);
      expect(at.getTime()).toBeLessThan(start + 3 * 60 * 60 * 1000);
    }
  });

  it('counts the places that the orders take', async () => {
    const open = orders.filter(({ status }) => status !== 'cancelled');
    for (const { _id, taken } of await store.deliverySlots.find()) {
      expect(open.filter(({ delivery }) => slotId(delivery) === _id)).toHaveLength(taken);
      expect(taken).toBeLessThanOrEqual(ORDERS_PER_WINDOW);
    }
  });

  it('has reviews only from people who got the product', async () => {
    const reviews = await store.reviews.find();
    expect(reviews.length).toBeGreaterThan(10);
    for (const { customerId, productId, at } of reviews) {
      const received = orders.some(
        (order) =>
          order.status === 'delivered' &&
          String(order.customer.id) === String(customerId) &&
          order.history.at(-1).at < at &&
          order.items.some((line) => String(line.productId) === String(productId)),
      );
      expect(received).toBe(true);
    }
  });
});
