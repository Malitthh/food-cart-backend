import { describe, expect, it } from 'vitest';
import { createAsk } from '../support/answers.js';
import {
  PASSWORD,
  addressInput,
  farmInput,
  productInput,
  uniqueEmail,
  vehicleInput,
  warehouseInput,
} from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { nameOf } from '../support/routes.js';
import { COAST, idOf, useShop } from '../support/shop.js';

// createAsk throws when an answer is not what docs/openapi.yaml says. So most of these tests only ask.
const shop = useShop();
const HOME = { city: 'New Farm', postalCode: '4005' };
const TOMORROW = '2026-05-02';

/** One of everything, so no list is empty. */
async function fullShop() {
  const [farmer, employee, admin] = [await shop.farmer(), await shop.as('employee'), await shop.as('admin')];
  const product = await shop.sell({ food: 'salmon', packAmount: 500, stock: 100 }, farmer);
  const { photos, transfers, reviews, favourites, payouts } = shop.services;
  const photo = await photos.add(farmer, await jpeg());
  await photos.approve(idOf(photo));
  const customer = await shop.as('customer');
  const deliver = async () =>
    shop.advance(await shop.buy(customer, [[product, 2]]), 'processing', 'shipped', 'delivered');
  const order = await deliver();
  await reviews.write(customer, idOf(product), { stars: 5, text: 'Sweet' });
  await favourites.add(customer, idOf(product));
  await payouts.record(admin, idOf(farmer), (await payouts.list())[0].payCents);
  // A sale that is still to be paid.
  await deliver();
  const items = shop.linesOf([[product, 5]]);
  await transfers.announce(farmer, { warehouseId: idOf(shop.home), day: TOMORROW, items });
  const restaurant = await shop.restaurant();
  const lunch = await shop.buy(restaurant, [[product, 20]]);
  await shop.advance(lunch, 'processing');
  const { driver, run } = await shop.planRun([lunch]);
  return {
    farmer,
    employee,
    admin,
    customer: await shop.fresh(customer),
    restaurant,
    driver,
    ...{ product, photo, order, run },
  };
}

describe('R8 every answer that somebody can read', () => {
  it('is what docs/openapi.yaml promises', async () => {
    const all = await fullShop();
    const { ask, list } = createAsk(shop);
    const [product, order, run] = [all.product, all.order, all.run].map(idOf);
    const ids = {
      ...{ '/products/{id}': product, '/products/{id}/reviews': product, '/farm/products/{id}': product },
      ...{ '/products/{id}/my-review': product, '/orders/{id}': order, '/staff/orders/{id}': order },
      ...{ '/staff/runs/{id}': run, '/driver/runs/{id}': run, '/farms/{id}': idOf(all.farmer) },
      '/photos/{id}': idOf(all.photo),
    };
    const queries = {
      '/places': { q: 'New' },
      '/delivery/slots': { warehouseId: idOf(shop.home) },
      '/warehouses/nearest': HOME,
    };
    const areas = {
      farm: 'farmer',
      staff: 'employee',
      driver: 'driver',
      admin: 'admin',
      business: 'restaurant',
    };
    for (const name of list.filter(({ method }) => method === 'get').map(nameOf)) {
      const path = name.slice('get '.length);
      const user = all[areas[path.split('/')[1]] ?? 'customer'];
      const { status, body } = await ask(name, user, { id: ids[path], query: queries[path] });
      expect([name, status]).toEqual([name, 200]);
      // An empty list would fit any description.
      const rows = Buffer.isBuffer(body) ? [body] : body.data;
      if (Array.isArray(rows)) expect([name, rows.length > 0]).toEqual([name, true]);
    }
  });
});

describe('R8 the answer to a change', () => {
  it('is what docs/openapi.yaml promises for an account', async () => {
    const { ask } = createAsk(shop);
    const own = { name: 'Emma Clarke', email: uniqueEmail(), password: PASSWORD };
    expect((await ask('post /auth/signup', null, { body: own })).status).toBe(201);
    const { email, password } = own;
    const { body } = await ask('post /auth/login', null, { body: { email, password } });
    expect(body.data).toMatchObject({ email, role: 'customer' });
    const customer = await shop.as('customer');
    await ask('patch /me', customer, { body: { address: addressInput() } });
    await ask('put /me/plus', customer, { body: { active: true } });
    const change = { current: PASSWORD, next: 'copper-kettle-9' };
    expect(await ask('post /me/password', customer, { body: change })).toEqual({ status: 204, body: null });
  });

  it('is what docs/openapi.yaml promises for an order, also when it is sent twice', async () => {
    const { ask } = createAsk(shop);
    const [product, customer] = [await shop.sell({ stock: 5 }), await shop.as('customer')];
    const items = shop.linesOf([[product, 1]]);
    await ask('post /orders/quote', null, { body: { items, to: HOME } });
    const meals = [{ recipeId: 'baked-salmon', people: 2, portion: 'normal' }];
    await ask('post /menus/basket', null, { body: { meals } });
    const sent = {
      key: 'my-order-1',
      body: { items, address: addressInput(), delivery: await shop.openTime() },
    };
    const first = await ask('post /orders', customer, sent);
    const second = await ask('post /orders', customer, sent);
    expect([first.status, second.status, second.body]).toEqual([201, 200, first.body]);
    const missing = ask('post /orders', customer, { ...sent, key: undefined });
    await expect(missing).rejects.toMatchObject({
      details: { fields: { 'Idempotency-Key': expect.any(String) } },
    });
    const { id } = first.body.data;
    const employee = await shop.as('employee');
    await ask('post /staff/orders/{id}/status', employee, { id, body: { status: 'processing' } });
    await ask('post /staff/orders/{id}/status', employee, { id, body: { status: 'cancelled' } });
  });

  it('is what docs/openapi.yaml promises for a farm and its products', async () => {
    const { ask } = createAsk(shop);
    const [farmer, employee] = [await shop.as('farmer'), await shop.as('employee')];
    await ask('put /farm', farmer, { body: farmInput() });
    const made = await ask('post /farm/products', farmer, { body: productInput() });
    const { id } = made.body.data;
    await ask('patch /farm/products/{id}', farmer, { id, body: { farmCents: 4_00 } });
    await ask('post /staff/products/{id}/approve', employee, { id });
    await ask('post /staff/products/{id}/reject', employee, { id, body: { reason: 'Out of season' } });
    expect((await ask('delete /farm/products/{id}', farmer, { id })).status).toBe(204);
    const offer = { farmId: idOf(farmer), ...productInput() };
    const offered = (await ask('post /staff/products', employee, { body: offer })).body.data;
    expect(offered.offer.by).toEqual({ name: employee.name });
    const accepted = await ask('post /farm/products/{id}/accept', farmer, {
      id: offered.id,
      body: { version: 1 },
    });
    // Which of our people wrote the offer is between us.
    expect(accepted.body.data.offer.by).toBeNull();
  });

  it('is what docs/openapi.yaml promises for warehouses, transfers and runs', async () => {
    const { ask } = createAsk(shop);
    const [admin, employee, driver] = [
      await shop.as('admin'),
      await shop.as('employee'),
      await shop.as('driver'),
    ];
    const made = await ask('post /admin/warehouses', admin, { body: warehouseInput(COAST) });
    const [fromId, toId] = [idOf(shop.home), made.body.data.id];
    const product = await shop.sell();
    const items = shop.linesOf([[product, 2]]);
    const moved = await ask('post /staff/transfers', employee, { body: { fromId, toId, items } });
    const { id } = moved.body.data;
    await ask('post /staff/transfers/{id}/send', employee, { id });
    await ask('post /staff/transfers/{id}/receive', employee, { id, body: { items } });

    const van = await ask('post /staff/vehicles', employee, { body: vehicleInput({ warehouseId: fromId }) });
    const order = await shop.buy(await shop.as('customer'), [[product, 1]]);
    await shop.advance(order, 'processing');
    const [driverId, vehicleId] = [idOf(driver), van.body.data.id];
    const plan = { ...order.delivery, driverId, vehicleId, orderIds: [idOf(order)] };
    const run = (await ask('post /staff/runs', employee, { body: plan })).body.data;
    await ask('post /driver/runs/{id}/start', driver, { id: run.id });
    for (const stop of [0, 1])
      await ask('post /driver/runs/{id}/stops', driver, { id: run.id, body: { stop } });
    expect((await shop.orderNow(order)).status).toBe('delivered');
  });
});
