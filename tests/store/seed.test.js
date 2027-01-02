import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, seedDemo } from '../../src/demo-data/seed.js';
import { RECIPES } from '../../src/data/recipes/index.js';
import { SOLD_FOODS } from '../../src/rules/foods.js';
import { slotId, startsAt } from '../../src/rules/delivery.js';
import { goodsOf, totalsFor } from '../../src/rules/money.js';
import { PLACES_PER_WINDOW, itemsIn } from '../../src/rules/space.js';
import { nightsFor } from '../../src/rules/ways.js';
import { createServices } from '../../src/services/index.js';
import { cheapPasswords, openStore } from '../support/shop.js';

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
  it('has one open and one declined offer for the farmer that people sign in as', async () => {
    const { _id } = await store.users.findOne({ email: DEMO_ACCOUNTS.farmer });
    const offers = await store.products.find({ offer: { $ne: null } }, { sort: { status: 1 } });
    expect(offers).toMatchObject([
      { status: 'declined', rejectionReason: expect.stringContaining('March') },
      { status: 'offered', offer: { by: { name: expect.any(String) }, version: 1 } },
    ]);
    for (const { farmId, offer } of offers) {
      expect(String(farmId)).toBe(String(_id));
      expect(offer.at.getTime()).toBeLessThan(now.getTime());
    }
  });

  it('lets everybody in the same way: with an application, and a yes from the admin', async () => {
    for (const { _id, role, approved } of await store.users.find()) {
      const application = await store.applications.findOne({ _id });
      if (['admin', 'customer'].includes(role)) expect([application, approved]).toEqual([null, true]);
      else expect({ role, ok: application.status === 'approved' }).toEqual({ role, ok: approved });
    }
    const states = (await store.applications.find({ status: { $ne: 'approved' } })).map(
      ({ status }) => status,
    );
    expect(states.sort()).toEqual(['draft', 'returned', 'sent', 'sent']);
  });

  it('shows somebody on foot who brings food to a neighbour, and a job that is still open', async () => {
    const walker = await store.users.findOne({ ride: 'foot', approved: true });
    const runs = await store.runs.find({ 'driver.id': walker._id });
    expect(runs.length).toBeGreaterThan(2);
    for (const { status, km, vehicle } of runs) {
      expect([status, vehicle]).toMatchObject(['done', { plate: '', type: 'foot' }]);
      expect(km).toBeLessThanOrEqual(4);
    }
    const { jobs } = createServices({ store, clock: () => now, passwords: cheapPasswords });
    expect(await jobs.list(walker)).not.toEqual([]);
  });

  it('gives the admin one paper that runs out and orders in trouble, and everybody only fresh news', async () => {
    const { overview } = createServices({ store, clock: () => now, passwords: cheapPasswords });
    const { tasks } = await overview.read();
    expect(tasks).toMatchObject({ applications: 2, expiring: 1, products: 1, offers: 1, orders: 1 });
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    expect(await store.notices.count({ at: { $lt: yesterday } })).toBe(0);
    expect(await store.notices.count()).toBeGreaterThan(10);
  });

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
    const sent = await store.transfers.find({
      'from.kind': 'warehouse',
      status: { $in: ['on-the-way', 'received'] },
    });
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
        sum(sent.filter(({ from }) => here(from))) -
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

  it('has one order that waits for goods, and farmers who are still to come', async () => {
    const [waiting, ...more] = orders.filter(({ arrived }) => !arrived);
    const [transfer] = await store.transfers.find({ status: 'planned' });
    expect(more).toEqual([]);
    expect(String(transfer.order.id)).toBe(String(waiting._id));
    expect(waiting.delivery.day >= waiting.readyDay).toBe(true);
    expect(nightsFor(transfer.km)).toBe(1);
    const coming = await store.transfers.find({ 'from.kind': 'farm', status: 'on-the-way' });
    expect(coming.length).toBeGreaterThan(1);
    expect(coming.filter(({ day }) => day <= '2026-05-20')).toEqual([]);
  });

  it('shows a farm that a store asks for more, and money for everybody, with something left for us', async () => {
    const farmer = await store.users.findOne({ email: DEMO_ACCOUNTS.farmer });
    const asked = { userId: farmer._id, kind: 'goods-asked' };
    expect(await store.notices.count(asked)).toBe(2);
    expect(await store.shelves.count({ farmId: farmer._id, askedAt: { $ne: null } })).toBe(2);
    const { payouts, reports } = createServices({ store, clock: () => now, passwords: cheapPasswords });
    expect(new Set((await payouts.list()).map(({ payee }) => payee.kind)).size).toBe(3);
    for (const role of ['farmer', 'store', 'driver']) {
      const user = await store.users.findOne({ email: DEMO_ACCOUNTS[role] });
      const { comingCents, unpaidCents, paidCents } = await payouts.ownEarnings(user);
      expect([comingCents, unpaidCents, paidCents].filter((cents) => cents <= 0)).toEqual([]);
    }
    const { keptCents, paidCents } = await reports.sales({});
    expect(keptCents / paidCents).toBeGreaterThan(0.01);
  });

  it('fills the calendar of every demo account, before and after today', async () => {
    const { calendar } = createServices({ store, clock: () => now, passwords: cheapPasswords });
    for (const [role, email] of Object.entries(DEMO_ACCOUNTS)) {
      const user = await store.users.findOne({ email });
      const { entries } = await calendar.read(user, { from: '2026-04-29', to: '2026-06-03' });
      const days = entries.map(({ day }) => day);
      expect({ [role]: days.filter((day) => day < '2026-05-13').length > 0 }).toEqual({ [role]: true });
      expect({ [role]: days.filter((day) => day > '2026-05-20').length > 0 }).toEqual({ [role]: true });
    }
  });

  it('has no order that still waits for a time that is over', () => {
    const waiting = orders.filter(({ status }) => ['pending', 'processing'].includes(status));
    expect(waiting.length).toBeGreaterThan(5);
    expect(waiting.filter(({ delivery }) => startsAt(delivery) < now)).toEqual([]);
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

  it('has one delivery time that is full, for the shop and for a full lorry', async () => {
    const full = await store.deliverySlots.find({ taken: PLACES_PER_WINDOW });
    expect(full.map(({ _id }) => _id.split('/').slice(1))).toEqual([['2026-05-22', '17-20']]);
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
