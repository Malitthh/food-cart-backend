import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, addressInput, productInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const statuses = (answers) => answers.map((answer) => answer.status).sort();

describe('R1 stock at checkout', () => {
  it('sells the last item to exactly one of two buyers', async () => {
    const product = await world.sell({ stock: 1 });
    const buyers = [await world.as('customer'), await world.as('customer')];

    const answers = await Promise.all(buyers.map((buyer) => world.buy(buyer, [[product, 1]])));

    expect(statuses(answers)).toEqual([201, 409]);
    expect(answers.find((answer) => answer.status === 409).error).toMatchObject({
      code: 'OUT_OF_STOCK',
      items: [{ productId: product.id, name: product.name, available: 0 }],
    });
    expect(await world.stockOf(product)).toBe(0);
  });

  it('never sells more than there is when ten people order at once', async () => {
    const product = await world.sell({ stock: 7 });
    const buyers = await Promise.all(Array.from({ length: 10 }, () => world.as('customer')));

    const answers = await Promise.all(buyers.map((buyer) => world.buy(buyer, [[product, 2]])));

    expect(answers.filter((answer) => answer.status === 201)).toHaveLength(3);
    expect(await world.stockOf(product)).toBe(1);
  });

  it('takes nothing when one line is short, and names every short line', async () => {
    const plenty = await world.sell({ name: 'Brown Onion', stock: 10 });
    const short = await world.sell({ name: 'Broccoli', stock: 2 });
    const gone = await world.sell({ name: 'Avocado', stock: 0 });
    const customer = await world.as('customer');

    const { status, error } = await world.buy(customer, [
      [plenty, 1],
      [short, 3],
      [gone, 1],
    ]);

    expect(status).toBe(409);
    expect(error.items).toEqual([
      { productId: short.id, name: 'Broccoli', available: 2 },
      { productId: gone.id, name: 'Avocado', available: 0 },
    ]);
    expect(await world.stockOf(plenty)).toBe(10);
    expect((await customer.get('/orders')).body.total).toBe(0);
  });

  it('does not sell a draft, and does not tell its name', async () => {
    const farmer = await world.farmer();
    const { data: draft } = await farmer.post('/farm/products', productInput({ name: 'Secret Fruit' }));

    const { status, error } = await world.buy(await world.as('customer'), [[draft, 1]]);

    expect(status).toBe(409);
    expect(error.items).toEqual([{ productId: draft.id, name: 'This product', available: 0 }]);
  });
});

describe('R1 the same order sent twice', () => {
  it('answers a repeat with the first order and takes the stock once', async () => {
    const product = await world.sell({ stock: 5 });
    const customer = await world.as('customer');

    const first = await world.buy(customer, [[product, 2]], { key: 'my-order-1' });
    const second = await world.buy(customer, [[product, 2]], { key: 'my-order-1' });

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.data).toEqual(first.data);
    expect(await world.stockOf(product)).toBe(3);
  });

  it('makes one order from five clicks at the same time, even for the last item', async () => {
    const product = await world.sell({ stock: 1 });
    const customer = await world.as('customer');

    const clicks = Array.from({ length: 5 }, () =>
      world.buy(customer, [[product, 1]], { key: 'my-order-1' }),
    );
    const answers = await Promise.all(clicks);

    expect(statuses(answers)).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(answers.map((answer) => answer.data.number)).size).toBe(1);
    expect((await customer.get('/orders')).body.total).toBe(1);
  });

  it('answers the same key for a different basket with the order that exists', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const { data: first } = await world.buy(customer, [[product, 1]], { key: 'my-order-1' });

    const { status, error } = await world.buy(customer, [[product, 2]], { key: 'my-order-1' });

    expect([status, error.code]).toEqual([409, 'ORDER_EXISTS']);
    expect(error.order).toEqual({ id: first.id, number: first.number });
    expect((await customer.get('/orders')).body.total).toBe(1);
  });

  it('keeps the keys of two customers apart', async () => {
    const product = await world.sell();
    const answers = [
      await world.buy(await world.as('customer'), [[product, 1]], { key: 'my-order-1' }),
      await world.buy(await world.as('customer'), [[product, 1]], { key: 'my-order-1' }),
    ];
    expect(statuses(answers)).toEqual([201, 201]);
  });

  it.each([
    ['a missing', undefined],
    ['a 7 letter', 'a'.repeat(7)],
    ['a 101 letter', 'a'.repeat(101)],
  ])('refuses %s key', async (_name, key) => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const body = {
      items: [{ productId: product.id, quantity: 1 }],
      address: addressInput(),
      delivery: await world.openTime(),
    };

    const { status, error } = await customer.post('/orders', body, key && { 'Idempotency-Key': key });

    expect(status).toBe(400);
    expect(error.fields).toHaveProperty('Idempotency-Key');
  });
});

describe('R2 what the customer pays', () => {
  it('uses the prices of the shop and keeps them in the order', async () => {
    const farmer = await world.farmer();
    const { data: product } = await farmer.post('/farm/products', productInput({ farmCents: 4_04 }));
    await (await world.as('employee')).post(`/staff/products/${product.id}/approve`);
    await world.count(product, 5);
    const customer = await world.as('customer');

    const { data: order } = await world.buy(customer, [[product, 3]]);
    await farmer.patch(`/farm/products/${product.id}`, { farmCents: 900_00 });

    const { data: later } = await customer.get(`/orders/${order.id}`);
    expect(later).toMatchObject({ goodsCents: 14_55, deliveryCents: 4_90, totalCents: 19_45 });
    expect(later.items[0]).toMatchObject({ priceCents: 4_85, quantity: 3, lineCents: 14_55 });
    expect(later.customer).toEqual({
      id: customer.user.id,
      name: customer.user.name,
      email: customer.user.email,
    });
  });

  it.each([
    ['a price', { priceCents: 1 }, 'items.0.priceCents'],
    ['a line total', { lineCents: 1 }, 'items.0.lineCents'],
  ])('refuses %s sent by the browser', async (_name, extra, field) => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const body = {
      items: [{ productId: product.id, quantity: 1, ...extra }],
      address: addressInput(),
      delivery: await world.openTime(),
    };

    const { status, error } = await customer.post('/orders', body, { 'Idempotency-Key': 'my-order-1' });

    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual([field]);
    expect(await world.stockOf(product)).toBe(20);
  });

  it.each(['customer', 'totalCents', 'status'])('refuses the field %s in an order', async (field) => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const body = {
      items: [{ productId: product.id, quantity: 1 }],
      address: addressInput(),
      delivery: await world.openTime(),
      [field]: 'mine',
    };
    const { error } = await customer.post('/orders', body, { 'Idempotency-Key': 'my-order-1' });
    expect(error.fields).toEqual({ [field]: 'This field is not allowed here' });
  });

  it.each([
    ['0', 0],
    ['501', 501],
    ['-1', -1],
    ['a half', 1.5],
    ['text', '2'],
    ['an object', { $gt: 0 }],
  ])('refuses %s as a quantity', async (_name, quantity) => {
    const product = await world.sell();
    const { status, error } = await world.buy(await world.as('customer'), [[product, quantity]]);
    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual(['items.0.quantity']);
  });

  it.each([1, 50])('accepts %i as a quantity', async (quantity) => {
    const product = await world.sell({ stock: 50 });
    expect((await world.buy(await world.as('customer'), [[product, quantity]])).status).toBe(201);
  });

  it('refuses 51 of one product in a home, where it is a typing mistake', async () => {
    const product = await world.sell({ stock: 60 });
    const { status, error } = await world.buy(await world.as('customer'), [[product, 51]]);
    expect(status).toBe(400);
    expect(error.fields).toEqual({ items: 'You can order at most 50 of one product' });
  });

  it('refuses an empty basket', async () => {
    const { error } = await world.buy(await world.as('customer'), []);
    expect(error.fields).toEqual({ items: 'Add at least 1' });
  });

  it('refuses the same product in two lines', async () => {
    const product = await world.sell();
    const basket = [
      [product, 1],
      [product, 1],
    ];
    const { error } = await world.buy(await world.as('customer'), basket);
    expect(error.fields).toEqual({ items: 'Put each product in the basket once' });
  });

  it.each([
    ['five cents below $80', 66_62, 79_95, 4_90],
    ['exactly $80', 66_66, 80_00, 0],
  ])('charges delivery for %s in the quote and in the order', async (_name, farmCents, priceCents, fee) => {
    const product = await world.sell({ farmCents });
    const customer = await world.as('customer');

    const { data: quote } = await customer.post('/orders/quote', {
      items: [{ productId: product.id, quantity: 1 }],
      to: { city: 'New Farm', postalCode: '4005' },
    });
    const { data: order } = await world.buy(customer, [[product, 1]]);

    const way = { deliveryCents: fee, transferCents: 0, totalCents: priceCents + fee };
    expect(quote).toMatchObject({ goodsCents: priceCents, problems: [], ways: [{ kind: 'near', ...way }] });
    expect(order).toMatchObject({ goodsCents: priceCents, ...way });
  });

  it('warns a guest in the quote about lines that cannot be bought', async () => {
    const short = await world.sell({ name: 'Broccoli', stock: 2, farmCents: 100_00 });
    const items = [
      { productId: short.id, quantity: 3 },
      { productId: UNKNOWN_ID, quantity: 1 },
    ];

    const { data } = await world.guest().post('/orders/quote', { items });

    expect(data.problems).toEqual([
      { productId: UNKNOWN_ID, name: 'This product', code: 'NOT_FOR_SALE', available: 0 },
      { productId: short.id, name: 'Broccoli', code: 'OUT_OF_STOCK', available: 2 },
    ]);
    expect(data.items).toHaveLength(1);
    expect(data.goodsCents).toBe(360_00);
  });

  it.each([
    ['a city of one letter', { city: 'X' }, 'address.city'],
    ['a postcode of 5 digits', { postalCode: '40055' }, 'address.postalCode'],
    ['a phone number with letters', { phone: 'call me' }, 'address.phone'],
    ['spaces as a name', { name: '     ' }, 'address.name'],
  ])('refuses an address with %s', async (_name, changes, field) => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const { status, error } = await world.buy(customer, [[product, 1]], { address: addressInput(changes) });
    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual([field]);
  });
});
