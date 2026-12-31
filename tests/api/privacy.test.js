import { describe, expect, it } from 'vitest';
import { PUBLIC } from '../../src/access.js';
import { PASSWORD } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const HOME = { city: 'New Farm', postalCode: '4005' };

/** One finished sale, so there is something to leak. */
async function sale() {
  const product = await world.sell({ stock: 300, name: 'Blue Swimmer Crab' });
  const customer = await world.as('customer');
  const { data: order } = await world.buy(customer, [[product, 2]]);
  await world.advance(order, 'processing', 'shipped', 'delivered');
  return { product, customer, order };
}

describe('R11 what a stranger can read', () => {
  it('has no person, no margin and no exact stock in any public answer', async () => {
    const { product } = await sale();
    const farm = (await world.guest().get('/farms')).data[0];
    const paths = world.app.routes
      .filter(({ method, access }) => method === 'get' && access === PUBLIC)
      .map(({ path }) => path.replace(':id', path.startsWith('/farms') ? farm.id : product.id))
      .map((path) => path.replace(':name', 'none'));
    const queries = {
      '/places': '?q=New',
      '/delivery/slots': `?warehouseId=${world.home.id}`,
      '/warehouses/nearest': '?city=New Farm&postalCode=4005',
    };

    const answers = await Promise.all(
      paths.map((path) => world.guest().get(encodeURI(path + (queries[path] ?? '')))),
    );

    const open = JSON.stringify(answers.map(({ body }) => body));
    expect(answers.filter(({ status }) => status === 200).length).toBeGreaterThan(8);
    expect(open).not.toMatch(/@foodcart|farmCents|farmersCents|sharePercent|bonus|passwordHash|"sold"/i);
    expect(open).not.toContain('Example Street');
    expect(open).not.toContain('298');
  });

  it('counts the stock only up to ten, for a restaurant too', async () => {
    const product = await world.sell({ stock: 300 });
    const few = await world.sell({ stock: 4, name: 'Few' });
    const seen = async (client, { id }) => (await client.get(`/products/${id}`)).data.stock;
    expect(await seen(world.guest(), product)).toBe(10);
    expect(await seen(world.guest(), few)).toBe(4);
    expect(await seen(await world.restaurant(), product)).toBe(10);
  });

  it('lets only a restaurant with a saved business ask for a large quantity', async () => {
    const product = await world.sell({ stock: 300 });
    const ask = (client) =>
      client.post('/orders/quote', { items: [{ productId: product.id, quantity: 200 }], to: HOME });
    expect((await ask(await world.as('restaurant'))).status).toBe(400);
    expect((await ask(await world.restaurant())).status).toBe(200);
  });

  it('gives orders numbers that say nothing about how many there are', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const numbers = [];
    for (let count = 0; count < 3; count += 1) {
      numbers.push((await world.buy(customer, [[product, 1]])).data.number);
    }
    for (const number of numbers)
      expect(number).toMatch(/^FC-[2-9A-HJ-KMNP-TV-Z]{4}-[2-9A-HJ-KMNP-TV-Z]{4}$/);
    expect(new Set(numbers).size).toBe(3);
  });
});

describe('R11 what our own people can read', () => {
  it('takes the doors of the homes from the driver when the run is over', async () => {
    const product = await world.sell();
    const { data: order } = await world.buy(await world.as('customer'), [[product, 1]]);
    await world.advance(order, 'processing');
    const planned = await world.planRun([order]);
    const home = async () =>
      (await planned.driver.get(`/driver/runs/${planned.run.id}`)).data.stops.find(
        ({ kind }) => kind === 'home',
      );

    expect(await home()).toMatchObject({ name: 'Emma Clarke', line1: '24 Example Street' });
    await planned.driver.post(`/driver/runs/${planned.run.id}/start`);
    await world.finishStops(planned, 'warehouse');
    await world.finishStops(planned, 'home');

    const gone = { name: null, phone: null, line1: null, line2: null, lat: null, lng: null };
    expect(await home()).toMatchObject({ ...gone, city: 'New Farm' });
    const { data: list } = await planned.driver.get('/driver/runs');
    expect(JSON.stringify(list)).not.toContain('Example Street');
  });
});

describe('R11 closing an account', () => {
  it('forgets who it was, and keeps what the books need', async () => {
    const { product, customer, order } = await sale();
    await customer.post(`/products/${product.id}/reviews`, { stars: 5, text: 'Sweet' });

    expect((await customer.post('/me/close', { password: PASSWORD })).status).toBe(204);

    const everything = JSON.stringify(
      await Promise.all([
        world.store.users.find({ _id: customer.user.id }),
        world.store.orders.find(),
        world.store.runs.find(),
        world.store.reviews.find(),
      ]),
    );
    for (const trace of [
      customer.user.email,
      customer.user.name,
      'Emma Clarke',
      'Example Street',
      '0491 570 006',
    ]) {
      expect(everything).not.toContain(trace);
    }
    expect(await world.store.orders.findOne({ _id: order.id })).toMatchObject({
      totalCents: order.totalCents,
    });
    expect((await customer.get('/me')).status).toBe(401);
    const login = { email: customer.user.email, password: PASSWORD };
    expect((await world.guest().post('/auth/login', login)).status).toBe(401);
  });

  it('asks for the password, and waits for food that is still coming', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    await world.buy(customer, [[product, 1]]);
    const wrong = await customer.post('/me/close', { password: 'Wrong-one' });
    const early = await customer.post('/me/close', { password: PASSWORD });
    expect([wrong.status, Object.keys(wrong.error.fields)]).toEqual([400, ['password']]);
    expect([early.status, early.error.code]).toEqual([409, 'CONFLICT']);
    expect((await customer.get('/me')).status).toBe(200);
  });
});
