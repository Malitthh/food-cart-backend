import { describe, expect, it } from 'vitest';
import { PASSWORD, businessInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

// A careful reader found these holes in finished code. Each test shows one, and keeps it closed.
const world = useWorld();
const NEW_FARM = { city: 'New Farm', postalCode: '4005' };
const lines = (...basket) => basket.map(([product, quantity]) => ({ productId: product.id, quantity }));
const quote = async (client, basket, to = NEW_FARM) =>
  (await client.post('/orders/quote', { items: lines(...basket), to })).data;
const cancel = (client, order) => client.post(`/orders/${order.id}/cancel`);

describe('R11 the stock stays our secret', () => {
  it('ends at 50 also in a quote that cannot be delivered', async () => {
    const full = await world.sell({ stock: 4321 });
    const none = await world.sell({ stock: 0, name: 'Sold out' });
    const { problems } = await quote(world.guest(), [
      [full, 50],
      [none, 50],
    ]);
    expect(problems.map(({ available }) => available)).toEqual([0]);
    const nearlyFull = await world.sell({ stock: 60, name: 'Elsewhere' });
    const coast = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    await world.count(full, 4321, coast);
    await world.count(full, -4321);
    const both = await quote(world.guest(), [
      [full, 50],
      [nearlyFull, 50],
      [none, 1],
    ]);
    expect(Math.max(...both.problems.map(({ available }) => available))).toBe(50);
  });

  it('cannot be counted by asking for bigger and bigger dinners', async () => {
    await world.sell({ name: 'Avocado', food: 'avocado', packAmount: 200, stock: 137 });
    const packs = async (people) => {
      const meals = Array.from({ length: 12 }, () => ({
        recipeId: 'avocado-toast',
        people,
        portion: 'large',
      }));
      const { data } = await world.guest().post('/menus/basket', { meals });
      return data.items.find(({ product }) => product.name === 'Avocado')?.quantity ?? 0;
    };
    const found = await Promise.all([2, 5, 10, 15, 20].map(packs));
    expect(Math.max(...found)).toBeGreaterThan(0);
    expect(Math.max(...found)).toBeLessThanOrEqual(50);
  });

  it('counts only what lies in an open warehouse', async () => {
    const coast = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    const product = await world.sell({ stock: 0 });
    await world.count(product, 30, coast);
    const inStock = async () => (await world.guest().get('/products?inStock=true')).data.length;
    expect(await inStock()).toBe(1);
    await (await world.as('admin')).patch(`/admin/warehouses/${coast.id}`, { active: false });
    expect(await inStock()).toBe(0);
    expect((await world.guest().get(`/products/${product.id}`)).data.stock).toBe(0);
  });
});

describe('R3 a product that somebody still needs', () => {
  /** A price change takes the product out of the shop, and that used to be enough to delete it. */
  async function draftOf(product, farmer) {
    await farmer.patch(`/farm/products/${product.id}`, { farmCents: 777 });
    return () => farmer.delete(`/farm/products/${product.id}`);
  }

  it('stays while an order can still give it back', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 5 }, farmer);
    const customer = await world.as('customer');
    const { data: order } = await world.buy(customer, [[product, 5]]);
    const remove = await draftOf(product, farmer);

    expect((await remove()).status).toBe(409);
    await cancel(customer, order);
    expect(await world.shelfOf(product)).toBe(5);
  });

  it('stays while a truck carries it', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 7 }, farmer);
    const to = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    const employee = await world.as('employee');
    const body = { fromId: world.home.id, toId: to.id, items: lines([product, 7]) };
    expect((await employee.post('/staff/transfers', body)).status).toBe(201);
    expect((await (await draftOf(product, farmer))()).status).toBe(409);
  });

  it('takes its empty shelves along, so the stock pages still open', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 3 }, farmer);
    await world.count(product, -3);
    expect((await (await draftOf(product, farmer))()).status).toBe(204);
    expect((await (await world.as('employee')).get('/staff/stock')).body.total).toBe(0);
    expect((await farmer.get('/farm/stock')).status).toBe(200);
  });

  it('keeps the food and the size of its pack together', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ food: 'salmon', packAmount: 500 }, farmer);
    const path = `/farm/products/${product.id}`;
    const change = async (changes) => (await farmer.patch(path, changes)).status;
    expect([await change({ packAmount: null }), await change({ food: null })]).toEqual([400, 400]);
    expect([await change({ packAmount: 400 }), await change({ food: null, packAmount: null })]).toEqual([
      200, 200,
    ]);
  });
});

describe('R2 nobody pays less, or more, than agreed', () => {
  async function member() {
    const product = await world.sell({ farmCents: 3600, stock: 50 });
    const customer = await world.as('customer');
    await customer.put('/me/plus', { active: true });
    const { data: first } = await world.buy(customer, [[product, 1]]);
    return { product, customer, first };
  }

  it('keeps the order with the Plus fee while another one uses it', async () => {
    const { product, customer, first } = await member();
    const { data: second } = await world.buy(customer, [[product, 1]]);
    expect([first.plusCents, second.plusCents, second.deliveryCents]).toEqual([990, 0, 0]);

    const refused = await cancel(customer, first);
    expect([refused.status, refused.error.message.includes(second.number)]).toEqual([409, true]);
    expect([(await cancel(customer, second)).status, (await cancel(customer, first)).status]).toEqual([
      200, 200,
    ]);
  });

  it('does not take away a month that was paid later', async () => {
    const { customer } = await member();
    const [paid] = await world.store.orders.find();
    const later = new Date('2026-07-01T00:00:00Z');
    await world.store.users.update({ _id: customer.user.id }, { $set: { 'plus.until': later } });
    expect((await cancel(customer, { id: paid._id })).status).toBe(200);
    expect((await world.store.users.findOne({ _id: customer.user.id })).plus.until).toEqual(later);
  });

  it('asks again when the price is not the one that the customer saw', async () => {
    const product = await world.sell({ stock: 5 });
    const customer = await world.as('customer');
    const [{ totalCents }] = (await quote(customer, [[product, 1]])).ways;
    const changed = await world.buy(customer, [[product, 1]], { expectedCents: totalCents - 1 });
    expect([changed.status, changed.error.code]).toEqual([409, 'PRICE_CHANGED']);
    expect(await world.shelfOf(product)).toBe(5);
    expect((await world.buy(customer, [[product, 1]], { expectedCents: totalCents })).status).toBe(201);
  });
});

describe('R11 a closed account', () => {
  it('leaves no name behind, also not a new one or that of a business', async () => {
    const product = await world.sell();
    const buyer = await world.restaurant();
    const { data: order } = await world.buy(buyer, [[product, 1]]);
    await buyer.patch('/me', { name: 'Realname Surname' });
    await cancel(buyer, order);
    expect((await buyer.post('/me/close', { password: PASSWORD })).status).toBe(204);

    const user = await world.store.users.findOne({ _id: buyer.user.id });
    const { history, business } = await world.store.orders.findOne({ _id: order.id });
    expect(JSON.stringify([user, history])).not.toMatch(/Realname|Copper Pan/);
    // An invoice needs its business: README.md says that it stays.
    expect(business.name).toBe(businessInput().name);
  });
});

describe('R5 plans that fit', () => {
  it('offers only a delivery time with room for the whole basket', async () => {
    const product = await world.sell({ stock: 500 });
    const buyer = await world.restaurant();
    const time = await world.openTime();
    await world.buy(buyer, [[product, 1]], { delivery: time });
    const [{ _id }] = await world.store.deliverySlots.find();
    await world.store.deliverySlots.update({ _id }, { $set: { taken: 6 } });
    const isOpen = async (quantity) => {
      const [{ days }] = (await quote(buyer, [[product, quantity]])).ways;
      return days.find(({ day }) => day === time.day).windows.find(({ window }) => window === time.window)
        .open;
    };
    expect([await isOpen(200), await isOpen(400)]).toEqual([true, false]);
  });

  it('does not turn a van with a planned run into a bike', async () => {
    const product = await world.sell();
    const { data: order } = await world.buy(await world.as('customer'), [[product, 1]]);
    const employee = await world.as('employee');
    await employee.post(`/staff/orders/${order.id}/status`, { status: 'processing' });
    const vehicle = await world.addVehicle({ type: 'van' });
    await world.planRun([order], { vehicle });
    expect((await employee.patch(`/staff/vehicles/${vehicle.id}`, { type: 'bike' })).status).toBe(409);
  });

  // Only MongoDB can fail here: the in-process store lets writers wait in line. GitHub runs it on both.
  it('lets a driver start one of two runs', async () => {
    const product = await world.sell();
    const employee = await world.as('employee');
    const driver = await world.as('driver');
    const runs = [];
    for (const window of ['14-17', '17-20']) {
      const delivery = { day: '2026-05-01', window };
      const { data: order } = await world.buy(await world.as('customer'), [[product, 1]], { delivery });
      await employee.post(`/staff/orders/${order.id}/status`, { status: 'processing' });
      runs.push((await world.planRun([order], { driver })).run);
    }
    const answers = await Promise.all(runs.map(({ id }) => driver.post(`/driver/runs/${id}/start`)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});

/** Reads outside a transaction take a moment here, as on a real server. That opens the gap between two people. */
describe('R1 two things at the same moment, on a slow database', () => {
  const later =
    (method) =>
    async (...args) => {
      const answer = await method(...args);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return answer;
    };
  const slow = useWorld({
    breakStore: (store) => ({
      ...store,
      deliverySlots: { ...store.deliverySlots, findOne: later(store.deliverySlots.findOne) },
      warehouses: { ...store.warehouses, count: later(store.warehouses.count) },
    }),
  });

  it('gives a closed account no order from a checkout that was already running', async () => {
    const product = await slow.sell();
    const customer = await slow.as('customer');
    const delivery = await slow.openTime();
    const [bought, closed] = await Promise.all([
      slow.buy(customer, [[product, 1]], { delivery }),
      new Promise((resolve) => setTimeout(resolve, 40)).then(() =>
        customer.post('/me/close', { password: PASSWORD }),
      ),
    ]);
    expect([bought.status, closed.status]).toEqual([401, 204]);
    expect(await slow.store.orders.count()).toBe(0);
    expect(await slow.stockOf(product)).toBe(20);
  });

  it('keeps one warehouse open when two admins close the last two', async () => {
    const coast = await slow.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    const admin = await slow.as('admin');
    const close = ({ id }) => admin.patch(`/admin/warehouses/${id}`, { active: false });
    const answers = await Promise.all([close(coast), close(slow.home)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
  });
});
