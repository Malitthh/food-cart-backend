import { describe, expect, it } from 'vitest';
import { ratingView } from '../../src/http/rating-views.js';
import { shownRating } from '../../src/rules/ratings.js';
import { PASSWORD } from '../support/data.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const ratings = () => shop.services.ratings;
const rate = (buyer, order, about, stars, text = '') =>
  ratings().write(buyer, idOf(order), { about, stars, text });

/** An order at the door, with the people who brought it there. */
async function delivered(buyer) {
  const customer = buyer ?? (await shop.as('customer'));
  const order = await shop.buy(customer, [[await shop.sell(), 1]]);
  await shop.advance(order, 'processing', 'shipped', 'delivered');
  const { runId } = await shop.orderNow(order);
  const { driver } = await shop.store.runs.findOne({ _id: runId });
  return { customer, order, driver: await shop.store.users.findOne({ _id: driver.id }) };
}
const homeNow = () => shop.store.warehouses.findOne({ _id: shop.home._id });

describe('R10 stars for the store and for the driver', () => {
  it('come from the buyer, each on its own, after the delivery', async () => {
    const { customer, order, driver } = await delivered();
    const before = await ratings().getOwn(customer, idOf(order));
    expect(before).toMatchObject({ allowed: true, store: { own: null }, driver: { own: null } });

    expect((await rate(customer, order, 'store', 4, 'Well packed.')).created).toBe(true);
    expect((await rate(customer, order, 'driver', 5)).created).toBe(true);
    const after = await ratings().getOwn(customer, idOf(order));
    expect(after).toMatchObject({ store: { own: { stars: 4 } }, driver: { own: { stars: 5 } } });
    expect(await homeNow()).toMatchObject({ ratingSum: 4, ratingCount: 1 });
    const driverNow = await shop.store.users.findOne({ _id: driver._id });
    expect(driverNow).toMatchObject({ ratingSum: 5, ratingCount: 1 });
  });

  it('come from a restaurant too', async () => {
    const { customer, order } = await delivered(await shop.restaurant());
    expect((await rate(customer, order, 'driver', 5)).created).toBe(true);
  });

  it('wait until the order is at the door', async () => {
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[await shop.sell(), 1]]);
    expect(await ratings().getOwn(customer, idOf(order))).toMatchObject({ allowed: false, driver: null });
    await shop.advance(order, 'processing', 'shipped');
    for (const about of ['store', 'driver']) {
      expect(await refusal(rate(customer, order, about, 1))).toEqual(['CONFLICT']);
    }
  });

  it('do not come from somebody else', async () => {
    const { order } = await delivered();
    const stranger = await shop.as('customer');
    expect(await refusal(rate(stranger, order, 'store', 1))).toEqual(['NOT_FOUND']);
    expect(await refusal(ratings().getOwn(stranger, idOf(order)))).toEqual(['NOT_FOUND']);
  });

  it('need a driver', async () => {
    const { customer, order } = await delivered();
    await shop.store.orders.update({ _id: order._id }, { $set: { runId: null } });
    expect(await refusal(rate(customer, order, 'driver', 5))).toEqual(['CONFLICT']);
  });

  it('count once for each order, also after a change or a double click', async () => {
    const { customer, order } = await delivered();
    expect(await together(...[1, 2, 3].map(() => rate(customer, order, 'store', 2)))).toEqual(
      Array(3).fill('ok'),
    );
    expect(await homeNow()).toMatchObject({ ratingSum: 2, ratingCount: 1 });
    expect((await rate(customer, order, 'store', 5)).created).toBe(false);
    expect(await homeNow()).toMatchObject({ ratingSum: 5, ratingCount: 1 });
  });

  it.each([
    [2, null],
    [3, 4.3],
  ])('become an average for everybody after %i people: %s', (ratingCount, average) => {
    expect(shownRating({ ratingSum: 13, ratingCount })).toEqual({ average, count: ratingCount });
  });
});

describe('R3 reading the stars', () => {
  it('ends for a store and a driver at their own', async () => {
    const first = await delivered();
    const second = await delivered();
    for (const { customer, order } of [first, second]) {
      await rate(customer, order, 'store', 5);
      await rate(customer, order, 'driver', 1, 'Left it in the rain.');
    }
    const count = async (user, query) => (await ratings().list(user, { ...PAGE, ...query })).total;
    const admin = await shop.as('admin');
    expect([await count(first.driver), await count(first.driver, { about: 'store' })]).toEqual([1, 1]);
    expect(await count(await shop.as('store'), { about: 'driver' })).toBe(2);
    expect([await count(admin), await count(admin, { about: 'driver' })]).toEqual([4, 2]);
    expect(await count(admin, { low: true })).toBe(2);
    const sums = await ratings().summary(first.driver, {});
    expect(sums).toEqual({ average: 1, count: 1, byStars: [1, 0, 0, 0, 0] });
  });

  it('shows an admin first who made people unhappy lately', async () => {
    const [good, bad] = [await delivered(), await delivered()];
    await rate(good.customer, good.order, 'driver', 5);
    await rate(bad.customer, bad.order, 'driver', 1);
    await rate(bad.customer, bad.order, 'store', 4);
    const people = await ratings().people();
    expect(people.map(({ about, average, low, lowNow }) => [about, average, low, lowNow])).toEqual([
      ['driver', 1, 1, 1],
      ['store', 4, 0, 0],
      ['driver', 5, 0, 0],
    ]);
    const admin = await shop.as('admin');
    const ofBad = await ratings().list(admin, { ...PAGE, who: idOf(bad.driver) });
    expect(ofBad.rows.map(({ stars }) => stars)).toEqual([1]);
    shop.time.now = new Date(shop.time.now.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect((await ratings().people())[0]).toMatchObject({ low: 1, lowNow: 0 });
  });

  it('of another store is not possible', async () => {
    const { customer, order } = await delivered();
    await rate(customer, order, 'store', 5);
    const other = { ...(await shop.as('store')), warehouseId: customer._id };
    expect((await ratings().list(other, PAGE)).total).toBe(0);
  });
});

describe('R11 a rating', () => {
  it('does not say who wrote it, and gives a driver no way to the door', async () => {
    const { customer, order, driver } = await delivered();
    const { rating } = await rate(customer, order, 'driver', 2, 'Rang twice and left.');
    const [forDriver, forAdmin] = [ratingView(rating, driver), ratingView(rating, { role: 'admin' })];
    expect([forDriver.number, forAdmin.number]).toEqual([null, order.number]);
    const text = JSON.stringify([forDriver, forAdmin]);
    for (const secret of [idOf(customer), customer.name, customer.email]) expect(text).not.toContain(secret);
    const { rows } = await shop.services.notices.list(driver);
    expect(rows.find(({ kind }) => kind === 'rating-new').number).toBeNull();
  });

  it('stays when the buyer closes the account, without the person', async () => {
    const { customer, order } = await delivered();
    await rate(customer, order, 'store', 4, 'Good.');
    await shop.services.closing.close(await shop.fresh(customer), { password: PASSWORD });
    expect(await homeNow()).toMatchObject({ ratingSum: 4, ratingCount: 1 });
  });
});

describe('R19 few stars', () => {
  it('reach the admin at once, and only once', async () => {
    const admin = await shop.as('admin');
    const { customer, order } = await delivered();
    const heard = async () => {
      const { rows } = await shop.services.notices.list(admin);
      return rows.filter(({ kind }) => kind === 'rating-low').length;
    };
    await rate(customer, order, 'store', 3);
    expect(await heard()).toBe(0);
    await rate(customer, order, 'store', 2);
    await rate(customer, order, 'store', 1);
    expect(await heard()).toBe(1);
    expect(await shop.services.ratings.overview()).toMatchObject({ stores: { count: 1 }, low: 1 });
  });
});
