import { describe, expect, it } from 'vitest';
import { PUBLIC, mayUse } from '../../src/access.js';
import * as input from '../../src/schemas/input.js';
import { createAsk } from '../support/answers.js';
import { PASSWORD, UNKNOWN_ID, businessInput, productInput } from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { nameOf } from '../support/routes.js';
import { idOf, refusal, useShop } from '../support/shop.js';

const shop = useShop();
const HOME = { city: 'New Farm', postalCode: '4005' };

/** What every endpoint that `isWanted` would send to this person. The ones that find nothing are left out. */
async function readAll(isWanted, user, idFor, queries) {
  const { ask, list } = createAsk(shop);
  const found = [];
  for (const route of list.filter(({ method, access }) => method === 'get' && isWanted(access))) {
    const sent = { id: idFor(route.path), query: queries[route.path] };
    const answer = await ask(nameOf(route), user, sent).catch(({ code }) => ({ code }));
    if (answer.code) expect([route.path, answer.code]).toEqual([route.path, 'NOT_FOUND']);
    else found.push(answer.body);
  }
  return { count: found.length, text: JSON.stringify(found) };
}

/** One finished sale, so there is something to leak. */
async function sale() {
  const farmer = await shop.farmer();
  const product = await shop.sell({ stock: 7_300, name: 'Blue Swimmer Crab' }, farmer);
  const customer = await shop.as('customer');
  const order = await shop.buy(customer, [[product, 2]]);
  await shop.advance(order, 'processing', 'shipped', 'delivered');
  return { farmer, product, customer, order };
}

describe('R11 what a stranger can read', () => {
  it('has no person, no margin and no exact stock in any public answer', async () => {
    const { farmer, product } = await sale();
    const queries = {
      '/places': { q: 'New' },
      '/delivery/slots': { warehouseId: idOf(shop.home) },
      '/warehouses/nearest': HOME,
    };
    const idFor = (path) => idOf(path.startsWith('/farms') ? farmer : product);
    const { count, text } = await readAll((access) => access === PUBLIC, null, idFor, queries);

    expect(count).toBeGreaterThan(8);
    expect(text).toContain('Blue Swimmer Crab');
    expect(text).not.toMatch(/@foodcart|farmCents|farmersCents|sharePercent|bonus|passwordHash|"sold"/i);
    expect(text).not.toContain('Example Street');
    // The two that were sold are gone. A number of its own, because 298 is also the energy of coriander.
    expect(text).not.toMatch(/\b7298\b/);
  });

  it('ends at 50 pieces, also in a quote that cannot be delivered', async () => {
    const [full, none] = [await shop.sell({ stock: 4321 }), await shop.sell({ stock: 0, name: 'Gone' })];
    const items = shop.linesOf([
      [full, 50],
      [none, 50],
    ]);
    const { problems } = await shop.services.orders.quote(undefined, { items, to: HOME });
    expect(problems.map(({ available }) => available)).toEqual([0]);
  });

  it('cannot be a large quantity, unless it is for a business that we know', async () => {
    const items = shop.linesOf([[await shop.sell({ stock: 300 }), 200]]);
    const ask = (buyer) => shop.services.orders.quote(buyer, { items, to: HOME });
    expect(await refusal(ask(undefined))).toEqual(['VALIDATION', 'items']);
    expect(await refusal(ask(await shop.as('restaurant')))).toEqual(['VALIDATION', 'items']);
    expect((await ask(await shop.restaurant())).items).toHaveLength(1);
  });

  it('cannot be counted by asking for bigger and bigger dinners', async () => {
    await shop.sell({ name: 'Avocado', food: 'avocado', packAmount: 200, stock: 137 });
    const packs = async (people) => {
      const meal = { recipeId: 'avocado-toast', people, portion: 'large' };
      const { items } = await shop.services.menus.basket(undefined, { meals: Array(12).fill(meal) });
      return items.find(({ product }) => product.name === 'Avocado')?.quantity ?? 0;
    };
    const most = Math.max(...(await Promise.all([2, 5, 10, 15, 20].map(packs))));
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(50);
  });

  it('does not tell how many orders there are', async () => {
    const [product, customer] = [await shop.sell(), await shop.as('customer')];
    const numbers = new Set();
    for (let count = 0; count < 3; count += 1) numbers.add((await shop.buy(customer, [[product, 1]])).number);
    expect(numbers.size).toBe(3);
    for (const number of numbers) {
      expect(number).toMatch(/^FC-[2-9A-HJ-KMNP-TV-Z]{4}-[2-9A-HJ-KMNP-TV-Z]{4}$/);
    }
  });
});

describe('R11 the names of our people', () => {
  /** Everything where one of our people did something for a farm or a buyer. */
  async function busyDay() {
    const { farmer, product, customer, order } = await sale();
    const admin = await shop.as('admin');
    const { photos, offers, transfers, payouts } = shop.services;
    await photos.reject(idOf(await photos.add(farmer, await jpeg())), 'Too dark');
    const offered = { farmId: idOf(farmer), ...productInput({ name: 'Offered' }) };
    await offers.create(admin, input.newOffer.parse(offered));
    const items = shop.linesOf([[product, 5]]);
    await transfers.announce(farmer, { warehouseId: idOf(shop.home), day: '2026-05-02', items });
    const { payCents } = (await payouts.list()).find(({ payee }) => payee.kind === 'farm');
    await payouts.record(admin, idOf(farmer), { kind: 'farm', expectedCents: payCents });
    const restaurant = await shop.restaurant();
    const lunch = await shop.buy(restaurant, [[product, 20]]);
    await shop.advance(lunch, 'processing', 'shipped');
    return { product, farmer, customer, order, restaurant, lunch };
  }

  it('stand in no answer to a farmer or a buyer', async () => {
    const { product, farmer, customer, order, restaurant, lunch } = await busyDay();
    const queries = { '/calendar': { from: '2026-04-20', to: '2026-05-20' } };
    for (const [user, own] of [
      [farmer, order],
      [customer, order],
      [restaurant, lunch],
    ]) {
      const isTheirs = (access) => access !== PUBLIC && mayUse(user.role, access);
      const idFor = (path) => idOf(path.startsWith('/orders') ? own : product);
      const { count, text } = await readAll(isTheirs, await shop.fresh(user), idFor, queries);
      expect(count).toBeGreaterThan(user.role === 'farmer' ? 8 : 4);
      expect(text).not.toMatch(/Test (store|admin|driver)/);
    }
  });
});

describe('R11 one product for an admin', () => {
  it('shows exactly what its row in the list of all products shows', async () => {
    const { farmer, product } = await sale();
    const admin = await shop.as('admin');
    await shop.draft(farmer, { name: 'Waiting' });
    const refused = await shop.sell({ name: 'Refused' }, farmer);
    await shop.services.products.reject(idOf(refused), 'Out of season');
    const offer = { farmId: idOf(farmer), ...productInput({ name: 'Offered' }) };
    await shop.services.offers.create(admin, input.newOffer.parse(offer));
    await shop.services.productPhotos.addOwn(farmer, idOf(product), await jpeg(600, 600));

    const { ask } = createAsk(shop);
    const rows = (await ask('get /staff/products', admin)).body.data;
    expect(rows.map(({ status }) => status).sort()).toEqual(['approved', 'draft', 'offered', 'rejected']);
    for (const row of rows) {
      expect((await ask('get /staff/products/{id}', admin, { id: row.id })).body.data).toEqual(row);
    }
  });

  it('is not found when nobody has this id', async () => {
    const { ask } = createAsk(shop);
    const admin = await shop.as('admin');
    for (const id of [UNKNOWN_ID, 'not-an-id']) {
      expect(await refusal(ask('get /staff/products/{id}', admin, { id }))).toEqual(['NOT_FOUND']);
    }
  });
});

describe('R11 closing an account', () => {
  const close = async (user, password = PASSWORD) =>
    shop.services.closing.close(await shop.fresh(user), { password });

  it('forgets who it was, and keeps what the books need', async () => {
    const { product, customer, order } = await sale();
    await shop.services.reviews.write(customer, idOf(product), { stars: 5, text: 'Sweet' });
    const menu = { name: 'For Aunt May', recipeIds: ['lentil-soup'], people: 2, portion: 'normal' };
    await shop.services.savedMenus.save(customer, menu);
    await close(customer);
    const { users, orders, runs, reviews } = shop.store;
    const tables = [users.find({ _id: customer._id }), orders.find(), runs.find(), reviews.find()];
    const everything = JSON.stringify(await Promise.all(tables));
    const traces = [
      customer.email,
      customer.name,
      'Emma Clarke',
      'Example Street',
      '0491 570 006',
      'Aunt May',
    ];
    for (const trace of traces) expect(everything).not.toContain(trace);
    expect((await shop.orderNow(order)).totalCents).toBe(order.totalCents);
    const login = shop.services.accounts.login({ email: customer.email, password: PASSWORD });
    expect(await refusal(login)).toEqual(['WRONG_LOGIN']);
  });

  it('leaves no name behind, also not a new one or that of a business', async () => {
    const buyer = await shop.restaurant();
    const order = await shop.buy(buyer, [[await shop.sell(), 1]]);
    await shop.services.accounts.updateProfile(buyer, { name: 'Realname Surname' });
    await shop.services.orders.cancelOwn(await shop.fresh(buyer), idOf(order));
    await close(buyer);
    const { history, business } = await shop.orderNow(order);
    expect(JSON.stringify([await shop.fresh(buyer), history])).not.toMatch(/Realname|Copper Pan/);
    // An invoice needs its business: README.md says that it stays.
    expect(business.name).toBe(businessInput().name);
  });

  it('asks for the password, and waits for food that is still coming', async () => {
    const customer = await shop.as('customer');
    await shop.buy(customer, [[await shop.sell(), 1]]);
    expect(await refusal(close(customer, 'Wrong-one'))).toEqual(['VALIDATION', 'password']);
    expect(await refusal(close(customer))).toEqual(['CONFLICT']);
    expect((await shop.fresh(customer)).active).toBe(true);
  });

  it('deletes the photos of a farmer whom an older version made a customer', async () => {
    const farmer = await shop.farmer();
    await shop.services.photos.add(farmer, await jpeg());
    await shop.store.users.update({ _id: farmer._id }, { $set: { role: 'customer' } });
    await close(farmer);
    expect([await shop.store.photos.count(), await shop.store.photoFiles.count()]).toEqual([0, 0]);
  });
});
