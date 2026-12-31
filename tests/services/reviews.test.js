import { describe, expect, it } from 'vitest';
import { reviewView } from '../../src/http/views.js';
import { UNKNOWN_ID } from '../support/data.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const reviews = () => shop.services.reviews;
const favourites = () => shop.services.favourites;

/** A customer who got the product at the door. */
async function buyerOf(product) {
  const customer = await shop.as('customer');
  await shop.advance(await shop.buy(customer, [[product, 1]]), 'processing', 'shipped', 'delivered');
  return customer;
}
const write = (customer, product, stars, text = '') =>
  reviews().write(customer, idOf(product), { stars, text });
const ratingOf = async (product) => {
  const { ratingSum, ratingCount } = await shop.store.products.findOne({ _id: product._id });
  return [ratingSum, ratingCount];
};

describe('R10 who may review', () => {
  it('is a customer who got the product, and the shop shows a short name', async () => {
    const product = await shop.sell();
    const customer = await buyerOf(product);
    await shop.services.accounts.updateProfile(customer, { name: 'Emma Rose Clarke' });
    const { created } = await write(await shop.fresh(customer), product, 4, 'Sweet and firm.');
    expect(created).toBe(true);
    const { rows, total } = await reviews().list(idOf(product), PAGE);
    expect([total, reviewView(rows[0])]).toMatchObject([
      1,
      { stars: 4, text: 'Sweet and firm.', author: 'Emma C.' },
    ]);
  });

  it('is nobody until the order is delivered', async () => {
    const product = await shop.sell();
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[product, 1]]);
    const mayReview = async () => (await reviews().getOwn(customer, idOf(product))).allowed;
    await shop.advance(order, 'processing', 'shipped');
    expect(await mayReview()).toBe(false);
    expect(await refusal(write(customer, product, 5))).toEqual(['CONFLICT']);
    await shop.advance(order, 'delivered');
    expect(await mayReview()).toBe(true);
    expect((await write(customer, product, 5)).created).toBe(true);
  });

  it('is not somebody who did not buy it', async () => {
    const product = await shop.sell();
    await buyerOf(product);
    expect(await refusal(write(await shop.as('customer'), product, 1))).toEqual(['CONFLICT']);
  });
});

describe('R10 the average', () => {
  it('counts every review', async () => {
    const product = await shop.sell();
    expect(await ratingOf(product)).toEqual([0, 0]);
    for (const stars of [5, 4, 4]) await write(await buyerOf(product), product, stars);
    expect(await ratingOf(product)).toEqual([13, 3]);
  });

  it('counts a changed review once', async () => {
    const product = await shop.sell();
    const customer = await buyerOf(product);
    await write(customer, product, 1, 'Too green');
    expect((await write(customer, product, 5, 'Ripe now')).created).toBe(false);
    expect(await ratingOf(product)).toEqual([5, 1]);
    expect((await reviews().getOwn(customer, idOf(product))).review.text).toBe('Ripe now');
  });

  it('counts five overlapping calls once', async () => {
    const product = await shop.sell();
    const customer = await buyerOf(product);
    const works = Array.from({ length: 5 }, () => write(customer, product, 4));
    expect(await together(...works)).toEqual(Array(5).fill('ok'));
    expect(await ratingOf(product)).toEqual([4, 1]);
  });
});

describe('R6 favourites', () => {
  const add = async (customer, id) => favourites().add(await shop.fresh(customer), id);
  const names = async (customer) =>
    (await favourites().list(await shop.fresh(customer))).map(({ name }) => name);

  it('show the last added first, and each product once', async () => {
    const customer = await shop.as('customer');
    const [banana, mango] = [await shop.sell({ name: 'Banana' }), await shop.sell({ name: 'Mango' })];
    for (const product of [banana, mango, banana]) await add(customer, idOf(product));
    expect(await names(customer)).toEqual(['Mango', 'Banana']);
  });

  it('can be removed, also twice', async () => {
    const customer = await shop.as('customer');
    const id = idOf(await shop.sell());
    await add(customer, id);
    for (let time = 0; time < 2; time += 1) await favourites().remove(await shop.fresh(customer), id);
    expect(await names(customer)).toEqual([]);
  });

  it('hide a product while it is not in the shop', async () => {
    const customer = await shop.as('customer');
    const id = idOf(await shop.sell({ name: 'Mango' }));
    await add(customer, id);
    await shop.services.products.reject(id, 'Out of season');
    expect(await names(customer)).toEqual([]);
    await shop.services.products.approve(id);
    expect(await names(customer)).toEqual(['Mango']);
  });

  it('refuse a draft and an unknown product', async () => {
    const customer = await shop.as('customer');
    const draft = await shop.draft(await shop.farmer());
    for (const id of [idOf(draft), UNKNOWN_ID]) {
      expect(await refusal(add(customer, id))).toEqual(['NOT_FOUND']);
    }
  });

  it('are 100, and not one more', async () => {
    const customer = await shop.as('customer');
    const id = idOf(await shop.sell());
    const keep = (length) => {
      const many = Array.from({ length }, (_, index) => index.toString(16).padStart(24, '0'));
      return shop.store.users.update({ _id: customer._id }, { $set: { favourites: many } });
    };
    await keep(99);
    await add(customer, id);
    await keep(100);
    await expect(add(customer, id)).rejects.toThrow('100');
  });
});

describe('R3 favourites', () => {
  it('belong to one customer', async () => {
    const [emma, jack] = [await shop.as('customer'), await shop.as('customer')];
    await favourites().add(emma, idOf(await shop.sell()));
    expect(await favourites().list(await shop.fresh(jack))).toEqual([]);
  });
});
