import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo } from '../../src/demo-data/seed.js';
import { RECIPES } from '../../src/data/recipes/index.js';
import { SOLD_FOODS } from '../../src/rules/foods.js';
import { slotId, startsAt } from '../../src/rules/delivery.js';
import { goodsOf, totalsFor } from '../../src/rules/money.js';
import { PLACES_PER_WINDOW, itemsIn } from '../../src/rules/space.js';
import { nightsFor } from '../../src/rules/ways.js';
import { cheapPasswords, openStore } from '../support/world.js';

const now = new Date('2026-05-20T04:00:00Z');
let store;
let orders;
// Every test here only reads, so one demo is enough for all.
beforeAll(async () => {
  store = await openStore();
  await seedDemo({ store, passwords: cheapPasswords, now });
  orders = await store.orders.find({}, { sort: { createdAt: 1 } });
  // Four weeks of business are thousands of small steps. A real MongoDB on a busy build server needs its time.
}, 120_000);
afterAll(() => store.close());

describe('R7 the demo data tells a true story', () => {
  it('has orders that add up, all from the past', async () => {
    const byId = (rows, key) => new Map(rows.map((row) => [String(key(row)), row]));
    const moved = byId(await store.transfers.find({ order: { $ne: null } }), ({ order }) => order.id);
    const people = byId(await store.users.find(), ({ _id }) => _id);
    for (const order of orders) {
      const transfer = moved.get(String(order._id));
      const plus = people.get(String(order.customer.id)).plus.active;
      const way = { km: order.km, transferKm: transfer?.km ?? null, plus, plusCents: order.plusCents };
      expect(order).toMatchObject({ ...goodsOf(order.items), ...totalsFor(order.goodsCents, way) });
      expect(order.history.at(-1).status).toBe(order.status);
      expect(order.createdAt.getTime()).toBeLessThan(now.getTime());
    }
  });

  it('sells every food that a recipe takes from the shop', async () => {
    const onSale = new Set((await store.products.find({ status: 'approved' })).map(({ food }) => food));
    const needed = new Set(RECIPES.flatMap(({ ingredients }) => ingredients.map(([food]) => food)));
    expect(onSale.size).toBeGreaterThan(0);
    expect([...needed].filter((food) => SOLD_FOODS.includes(food) && !onSale.has(food))).toEqual([]);
  });

  it('counts as sold what was ordered and not cancelled', async () => {
    const lines = orders.filter((order) => order.status !== 'cancelled').flatMap((order) => order.items);
    for (const product of await store.products.find()) {
      const own = lines.filter((line) => String(line.productId) === String(product._id));
      expect(product.sold).toBe(own.reduce((sum, line) => sum + line.quantity, 0));
    }
  });

  it('keeps exactly the vehicles of driving runs busy', async () => {
    const busy = (await store.vehicles.find({ status: 'on-delivery' })).map((vehicle) => vehicle.plate);
    const driving = (await store.runs.find({ status: 'driving' })).map((run) => run.vehicle.plate);
    expect(driving.sort()).toEqual(busy.sort());
    expect(busy).toHaveLength(1);
  });

  it('has on every shelf what came in minus what went out', async () => {
    const counted = await store.stockChanges.find();
    const transfers = await store.transfers.find({ status: 'received' });
    const planned = await store.transfers.find({ status: 'planned' });
    const taken = orders.filter((order) => order.status !== 'cancelled');
    for (const shelf of await store.shelves.find()) {
      const here = (row) => String(row.id ?? row.warehouseId) === String(shelf.warehouseId);
      const mine = (row) => String(row.productId) === String(shelf.productId);
      const sum = (rows) => itemsIn(rows.flatMap(({ items }) => items).filter(mine));
      const changes = counted.filter((row) => here(row) && mine(row));
      const moved = itemsIn(
        planned
          .filter(({ from }) => here(from))
          .flatMap(({ items }) => items)
          .filter(mine),
      );
      const late = itemsIn(
        planned
          .filter(({ to }) => here(to))
          .flatMap(({ items }) => items)
          .filter(mine),
      );
      const expected =
        sum(transfers.filter(({ to }) => here(to))) +
        changes.reduce((total, { change }) => total + change, 0) -
        sum(taken.filter(({ warehouse }) => here(warehouse))) -
        moved +
        late;
      expect(shelf.quantity).toBe(expected);
    }
  });

  it('shows every case a visitor should see', async () => {
    const forSale = { status: 'approved' };
    expect(await store.products.count({ ...forSale, stock: 0 })).toBe(1);
    expect(await store.shelves.count({ quantity: 0 })).toBeGreaterThan(4);
    expect(await store.products.count({ status: 'draft' })).toBe(1);
    expect(new Set(orders.map((order) => order.status)).size).toBe(5);
    expect(new Set(orders.map(({ warehouse }) => warehouse.name)).size).toBe(4);
    expect(orders.filter(({ plusCents }) => plusCents > 0)).toHaveLength(1);
    expect(orders.filter(({ business }) => business).length).toBeGreaterThan(5);
    expect(await store.payouts.count({ bonusCents: { $gt: 0 } })).toBeGreaterThan(0);
  });

  it('gives every farm a headline and favourites that are for sale', async () => {
    const sold = await store.products.find({ status: 'approved' });
    for (const { _id, headline, favourites } of await store.farms.find()) {
      expect(headline.length).toBeGreaterThan(10);
      expect(favourites.length).toBeGreaterThan(1);
      const own = sold
        .filter(({ farmId }) => String(farmId) === String(_id))
        .map((product) => String(product._id));
      expect(own).toEqual(expect.arrayContaining(favourites.map(String)));
    }
  });

  it('has one order that waits for goods, and one farmer on the way', async () => {
    const [waiting, ...more] = orders.filter(({ arrived }) => !arrived);
    const [transfer] = await store.transfers.find({ status: 'planned' });
    expect(more).toEqual([]);
    expect(String(transfer.order.id)).toBe(String(waiting._id));
    expect(waiting.delivery.day >= waiting.readyDay).toBe(true);
    expect(nightsFor(transfer.km)).toBe(1);
    expect(await store.transfers.count({ 'from.kind': 'farm', status: 'on-the-way' })).toBe(1);
  });

  it('gives every order a number that does not count', () => {
    const numbers = orders.map(({ number }) => number);
    for (const number of numbers) expect(number).toMatch(/^FC-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(new Set(numbers).size).toBe(orders.length);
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
      const own = open.filter(({ warehouse, delivery }) => slotId(warehouse.id, delivery) === _id);
      expect(own.reduce((sum, { places }) => sum + places, 0)).toBe(taken);
      expect(taken).toBeLessThanOrEqual(PLACES_PER_WINDOW);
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
