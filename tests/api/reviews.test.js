import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const ratingOf = async ({ id }) => (await world.guest().get(`/products/${id}`)).data.rating;

/** A customer who got the product at the door. */
async function buyerOf(product) {
  const customer = await world.as('customer');
  const { data: order } = await world.buy(customer, [[product, 1]]);
  await world.advance(order, 'processing', 'shipped', 'delivered');
  return customer;
}
const review = (customer, { id }, stars, text = '') =>
  customer.post(`/products/${id}/reviews`, { stars, text });

describe('R10 who may review', () => {
  it('lets a customer review what was delivered, and shows a short name', async () => {
    const product = await world.sell();
    const customer = await buyerOf(product);
    await customer.patch('/me', { name: 'Emma Rose Clarke' });

    const { status } = await review(customer, product, 4, 'Sweet and firm.');

    expect(status).toBe(201);
    const { body } = await world.guest().get(`/products/${product.id}/reviews`);
    expect(body).toMatchObject({
      total: 1,
      data: [{ stars: 4, text: 'Sweet and firm.', author: 'Emma C.' }],
    });
  });

  it('refuses a review until the order is delivered', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const { data: order } = await world.buy(customer, [[product, 1]]);
    const mayReview = async () => (await customer.get(`/products/${product.id}/my-review`)).data.allowed;

    await world.advance(order, 'processing', 'shipped');
    expect(await mayReview()).toBe(false);
    expect((await review(customer, product, 5)).error.code).toBe('CONFLICT');

    await world.advance(order, 'delivered');
    expect(await mayReview()).toBe(true);
    expect((await review(customer, product, 5)).status).toBe(201);
  });

  it('refuses a review of a product that somebody else bought', async () => {
    const product = await world.sell();
    await buyerOf(product);
    expect((await review(await world.as('customer'), product, 1)).status).toBe(409);
  });

  it.each([
    ['0 stars', { stars: 0, text: '' }, 'stars'],
    ['6 stars', { stars: 6, text: '' }, 'stars'],
    ['half a star', { stars: 4.5, text: '' }, 'stars'],
    ['501 letters', { stars: 5, text: 'a'.repeat(501) }, 'text'],
    ['a name', { stars: 5, text: '', author: 'The Queen' }, 'author'],
  ])('refuses %s', async (_name, body, field) => {
    const product = await world.sell();
    const { status, error } = await (await buyerOf(product)).post(`/products/${product.id}/reviews`, body);
    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual([field]);
  });
});

describe('R10 the average', () => {
  it('has no average before the first review', async () => {
    expect(await ratingOf(await world.sell())).toEqual({ average: null, count: 0 });
  });

  it('is rounded to one decimal', async () => {
    const product = await world.sell();
    for (const stars of [5, 4, 4]) await review(await buyerOf(product), product, stars);
    expect(await ratingOf(product)).toEqual({ average: 4.3, count: 3 });
  });

  it('counts a changed review once', async () => {
    const product = await world.sell();
    const customer = await buyerOf(product);
    await review(customer, product, 1, 'Too green');

    const { status } = await review(customer, product, 5, 'Ripe now');

    expect(status).toBe(200);
    expect(await ratingOf(product)).toEqual({ average: 5, count: 1 });
    expect((await customer.get(`/products/${product.id}/my-review`)).data.review.text).toBe('Ripe now');
  });

  it('counts five clicks at the same time once', async () => {
    const product = await world.sell();
    const customer = await buyerOf(product);

    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => review(customer, product, 4)));

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(await ratingOf(product)).toEqual({ average: 4, count: 1 });
  });
});

describe('R6 favourites', () => {
  const names = async (customer) => (await customer.get('/me/favourites')).data.map(({ name }) => name);

  it('shows the last added first, and each product once', async () => {
    const customer = await world.as('customer');
    const banana = await world.sell({ name: 'Banana' });
    const mango = await world.sell({ name: 'Mango' });

    for (const { id } of [banana, mango, banana]) await customer.post(`/me/favourites/${id}`);

    expect(await names(customer)).toEqual(['Mango', 'Banana']);
  });

  it('can be removed, also twice', async () => {
    const customer = await world.as('customer');
    const { id } = await world.sell();
    await customer.post(`/me/favourites/${id}`);
    const answers = [
      await customer.delete(`/me/favourites/${id}`),
      await customer.delete(`/me/favourites/${id}`),
    ];
    expect(answers.map(({ status }) => status)).toEqual([204, 204]);
    expect(await names(customer)).toEqual([]);
  });

  it('hides a product while it is not in the shop', async () => {
    const customer = await world.as('customer');
    const employee = await world.as('employee');
    const { id } = await world.sell({ name: 'Mango' });
    await customer.post(`/me/favourites/${id}`);

    await employee.post(`/staff/products/${id}/reject`, { reason: 'Out of season' });
    expect(await names(customer)).toEqual([]);

    await employee.post(`/staff/products/${id}/approve`);
    expect(await names(customer)).toEqual(['Mango']);
  });

  it('refuses a draft and an unknown product', async () => {
    const customer = await world.as('customer');
    const { data: draft } = await (await world.as('supplier')).post('/supplier/products', productInput());
    for (const id of [draft.id, UNKNOWN_ID]) {
      expect((await customer.post(`/me/favourites/${id}`)).status).toBe(404);
    }
  });

  it('keeps 100 and says so at the next one', async () => {
    const customer = await world.as('customer');
    const { id } = await world.sell();
    const many = Array.from({ length: 100 }, (_, index) => index.toString(16).padStart(24, '0'));
    await world.store.users.update({ _id: customer.user.id }, { $set: { favourites: many } });

    const { status, error } = await customer.post(`/me/favourites/${id}`);

    expect(status).toBe(409);
    expect(error.message).toContain('100');
  });
});

describe('R3 favourites', () => {
  it('belong to one customer', async () => {
    const [emma, jack] = [await world.as('customer'), await world.as('customer')];
    const { id } = await world.sell();
    await emma.post(`/me/favourites/${id}`);
    expect((await jack.get('/me/favourites')).data).toEqual([]);
  });
});
