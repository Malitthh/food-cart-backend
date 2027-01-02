import { describe, expect, it } from 'vitest';
import { createAsk } from '../support/answers.js';
import { applicant } from '../support/applicants.js';
import {
  PASSWORD,
  addressInput,
  businessInput,
  farmInput,
  productInput,
  uniqueEmail,
  vehicleInput,
} from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { nameOf } from '../support/routes.js';
import { COAST, idOf, useShop } from '../support/shop.js';

// createAsk throws when an answer is not what docs/openapi.yaml says. So most of these tests only ask.
const shop = useShop();
const HOME = { city: 'New Farm', postalCode: '4005' };
const TOMORROW = '2026-05-02';
const MENU = { name: 'Sunday', recipeIds: ['baked-salmon'], people: 2, portion: 'normal' };

/** One of everything, so no list is empty. */
async function fullShop() {
  const [farmer, owner, admin] = [await shop.farmer(), await shop.as('store'), await shop.as('admin')];
  const product = await shop.sell({ food: 'salmon', packAmount: 500, stock: 100 }, farmer);
  const { photos, transfers, reviews, ratings, favourites, savedMenus, payouts } = shop.services;
  const photo = await photos.add(farmer, await jpeg());
  await photos.approve(idOf(photo));
  const customer = await shop.as('customer');
  const deliver = async () =>
    shop.advance(await shop.buy(customer, [[product, 2]]), 'processing', 'shipped', 'delivered');
  const order = await deliver();
  await reviews.write(customer, idOf(product), { stars: 5, text: 'Sweet' });
  for (const about of ['store', 'driver'])
    await ratings.write(customer, idOf(order), { about, stars: 4, text: '' });
  await favourites.add(customer, idOf(product));
  await savedMenus.save(customer, MENU);
  const { payCents } = (await payouts.list()).find(({ payee }) => payee.kind === 'farm');
  await payouts.record(admin, idOf(farmer), { kind: 'farm', expectedCents: payCents });
  // A sale that is still to be paid.
  await deliver();
  const items = shop.linesOf([[product, 5]]);
  await transfers.announce(farmer, { warehouseId: idOf(shop.home), day: TOMORROW, items });
  const restaurant = await shop.restaurant();
  const lunch = await shop.buy(restaurant, [[product, 20]]);
  await shop.advance(lunch, 'processing');
  const { driver, run } = await shop.planRun([lunch]);
  // Something for a driver to take, and something that an admin has to look at.
  await shop.advance(await shop.buy(customer, [[product, 1]]), 'processing');
  const { user: newcomer, document } = await applicant(shop, 'driver');
  await shop.services.applications.send(newcomer);
  return {
    ...{ farmer, owner, admin, restaurant, driver, newcomer, document },
    customer: await shop.fresh(customer),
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
      '/staff/products/{id}': product,
      ...{ '/products/{id}/my-review': product, '/orders/{id}': order, '/staff/orders/{id}': order },
      '/orders/{id}/ratings': order,
      ...{ '/staff/runs/{id}': run, '/driver/runs/{id}': run, '/farms/{id}': idOf(all.farmer) },
      '/photos/{id}': idOf(all.photo),
      ...{ '/application/documents/{id}': all.document, '/admin/documents/{id}': all.document },
      '/admin/applications/{id}': idOf(all.newcomer),
    };
    const queries = {
      '/places': { q: 'New' },
      '/delivery/slots': { warehouseId: idOf(shop.home) },
      '/warehouses/nearest': HOME,
    };
    const areas = {
      farm: 'farmer',
      application: 'newcomer',
      staff: 'owner',
      driver: 'driver',
      admin: 'admin',
      business: 'restaurant',
      ratings: 'owner',
    };
    for (const name of list.filter(({ method }) => method === 'get').map(nameOf)) {
      const path = name.slice('get '.length);
      const forAdmins = /^.staff.(products|photos|farms)/.test(path);
      const user = forAdmins ? all.admin : all[areas[path.split('/')[1]] ?? 'customer'];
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
    const owner = await shop.as('store');
    await ask('post /staff/orders/{id}/status', owner, { id, body: { status: 'processing' } });
    await ask('post /staff/orders/{id}/status', owner, { id, body: { status: 'cancelled' } });
  });

  it('is what docs/openapi.yaml promises for a farm and its products', async () => {
    const { ask } = createAsk(shop);
    const [farmer, admin] = [await shop.as('farmer'), await shop.as('admin')];
    await ask('put /farm', farmer, { body: farmInput() });
    const made = await ask('post /farm/products', farmer, { body: productInput() });
    const { id } = made.body.data;
    await ask('patch /farm/products/{id}', farmer, { id, body: { farmCents: 4_00 } });
    await ask('post /staff/products/{id}/approve', admin, { id });
    await ask('post /staff/products/{id}/reject', admin, { id, body: { reason: 'Out of season' } });
    expect((await ask('delete /farm/products/{id}', farmer, { id })).status).toBe(204);
    const offer = { farmId: idOf(farmer), ...productInput() };
    const offered = (await ask('post /staff/products', admin, { body: offer })).body.data;
    expect(offered.offer.by).toEqual({ name: admin.name });
    const accepted = await ask('post /farm/products/{id}/accept', farmer, {
      id: offered.id,
      body: { version: 1 },
    });
    // Which of our people wrote the offer is between us.
    expect(accepted.body.data.offer.by).toBeNull();
  });

  it('is what docs/openapi.yaml promises for warehouses, transfers and runs', async () => {
    const { ask } = createAsk(shop);
    const coast = await shop.warehouse(COAST);
    const [owner, other, driver] = [
      await shop.as('store'),
      await shop.as('store', { warehouseId: coast._id }),
      await shop.as('driver'),
    ];
    const [fromId, toId] = [idOf(shop.home), idOf(coast)];
    const product = await shop.sell();
    const items = shop.linesOf([[product, 2]]);
    const moved = await ask('post /staff/transfers', owner, { body: { fromId, toId, items } });
    const { id } = moved.body.data;
    await ask('post /staff/transfers/{id}/send', owner, { id });
    await ask('post /staff/transfers/{id}/receive', other, { id, body: { items } });

    const van = await ask('post /staff/vehicles', owner, { body: vehicleInput({ warehouseId: fromId }) });
    const order = await shop.buy(await shop.as('customer'), [[product, 1]]);
    await shop.advance(order, 'processing');
    const [driverId, vehicleId] = [idOf(driver), van.body.data.id];
    const plan = { ...order.delivery, driverId, vehicleId, orderIds: [idOf(order)] };
    const run = (await ask('post /staff/runs', owner, { body: plan })).body.data;
    await ask('post /driver/runs/{id}/start', driver, { id: run.id });
    for (const stop of [0, 1])
      await ask('post /driver/runs/{id}/stops', driver, { id: run.id, body: { stop } });
    expect((await shop.orderNow(order)).status).toBe('delivered');
  });
});

describe('R8 the answer to the other changes', () => {
  const made = ({ body }) => body.data.id;

  it('is what docs/openapi.yaml promises for photos', async () => {
    const { ask } = createAsk(shop);
    const [farmer, admin, body] = [await shop.farmer(), await shop.as('admin'), await jpeg(600, 600)];
    const [first, second] = [
      made(await ask('post /farm/photos', farmer, { body })),
      made(await ask('post /farm/photos', farmer, { body })),
    ];
    const { body: sorted } = await ask('put /farm/photos/order', farmer, { body: { ids: [second, first] } });
    expect(sorted.data.map(({ id }) => id)).toEqual([second, first]);
    await ask('patch /farm/photos/{id}', farmer, { id: first, body: { caption: 'Our dam' } });
    await ask('post /staff/photos/{id}/approve', admin, { id: first });
    await ask('post /staff/photos/{id}/reject', admin, { id: first, body: { reason: 'Too dark' } });
    await ask('delete /farm/photos/{id}', farmer, { id: first });

    const { id } = (await ask('post /farm/products', farmer, { body: productInput() })).body.data;
    await ask('post /farm/products/{id}/photo', farmer, { id, body });
    const offer = { farmId: idOf(farmer), ...productInput() };
    const offered = made(await ask('post /staff/products', admin, { body: offer }));
    await ask('post /staff/products/{id}/photo', admin, { id: offered, body });
    await ask('delete /staff/products/{id}/photo', admin, { id: offered });
  });

  it('is what docs/openapi.yaml promises for offers and stock', async () => {
    const { ask } = createAsk(shop);
    const [farmer, admin] = [await shop.farmer(), await shop.as('admin')];
    const offer = { farmId: idOf(farmer), ...productInput() };
    const id = made(await ask('post /staff/products', admin, { body: offer }));
    const changed = await ask('patch /staff/products/{id}', admin, { id, body: { farmCents: 4_00 } });
    const { version } = changed.body.data.offer;
    await ask('post /farm/products/{id}/decline', farmer, { id, body: { version, reason: 'Too low' } });
    expect((await ask('delete /staff/products/{id}', admin, { id })).status).toBe(204);

    const product = await shop.sell({}, farmer);
    const warehouseId = idOf(shop.home);
    const counted = { warehouseId, change: 5, reason: 'Counted' };
    const { body } = await ask('post /staff/products/{id}/stock', admin, {
      id: idOf(product),
      body: counted,
    });
    expect(body.data.quantity).toBe(25);
    const asked = { id: idOf(product), body: { warehouseId } };
    const { body: answer } = await ask('post /staff/products/{id}/ask', admin, asked);
    expect(answer.data.askedAt).toBe(shop.time.now.toISOString());
    const items = shop.linesOf([[product, 5]]);
    const bring = { warehouseId, day: TOMORROW, items };
    const delivery = made(await ask('post /farm/deliveries', farmer, { body: bring }));
    await ask('post /farm/deliveries/{id}/cancel', farmer, { id: delivery });
    const coast = await shop.warehouse(COAST);
    const plan = { fromId: warehouseId, toId: idOf(coast), items };
    const transfer = made(await ask('post /staff/transfers', admin, { body: plan }));
    await ask('post /staff/transfers/{id}/cancel', admin, { id: transfer });
  });

  it('is what docs/openapi.yaml promises for a buyer', async () => {
    const { ask } = createAsk(shop);
    const { product, customer, restaurant } = await fullShop();
    const id = idOf(product);
    const again = await ask('post /products/{id}/reviews', customer, { id, body: { stars: 4, text: '' } });
    expect(again.status).toBe(200);
    await ask('delete /me/favourites/{id}', customer, { id });
    await ask('post /me/favourites/{id}', customer, { id });
    const menu = await ask('post /me/menus', customer, { body: { ...MENU, name: 'Monday' } });
    const own = { id: menu.body.data.id };
    await ask('put /me/menus/{id}', customer, { ...own, body: { ...MENU, name: 'Tuesday' } });
    expect((await ask('delete /me/menus/{id}', customer, own)).status).toBe(204);
    await ask('put /business', restaurant, { body: businessInput() });
    const guest = await shop.as('customer');
    const order = await shop.buy(guest, [[product, 1]]);
    const { body } = await ask('post /orders/{id}/cancel', guest, { id: idOf(order) });
    expect(body.data.status).toBe('cancelled');
    expect((await ask('post /me/close', guest, { body: { password: PASSWORD } })).status).toBe(204);
    expect((await ask('post /auth/logout', customer)).status).toBe(204);
  });

  it('is what docs/openapi.yaml promises for a store and for the admin', async () => {
    const { ask } = createAsk(shop);
    const { farmer, admin, owner, run } = await fullShop();
    expect((await ask('delete /staff/runs/{id}', owner, { id: idOf(run) })).status).toBe(204);
    const id = idOf(await shop.addVehicle());
    await ask('patch /staff/vehicles/{id}', owner, { id, body: { status: 'off-road' } });
    await ask('delete /staff/vehicles/{id}', owner, { id });
    const unpaid = await shop.services.payouts.list();
    const { payCents } = unpaid.find(({ payee }) => payee.kind === 'farm');
    const pay = { kind: 'farm', expectedCents: payCents };
    await ask('post /admin/payouts/{id}', admin, { id: idOf(farmer), body: pay });
    const coast = idOf(await shop.warehouse(COAST));
    await ask('patch /admin/warehouses/{id}', admin, { id: coast, body: { active: false } });
    const person = { name: 'New Admin', email: uniqueEmail(), password: PASSWORD, role: 'admin' };
    const user = made(await ask('post /admin/users', admin, { body: person }));
    const { body } = await ask('patch /admin/users/{id}', admin, { id: user, body: { active: false } });
    expect(body.data).toMatchObject({ role: 'admin', active: false });
  });
});
