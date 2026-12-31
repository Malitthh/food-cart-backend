import { describe, expect, it } from 'vitest';
import * as input from '../../src/schemas/input.js';
import { UNKNOWN_ID, addressInput } from '../support/data.js';
import { idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const HOME = { city: 'New Farm', postalCode: '4005' };
const quote = async (buyer, basket, to = HOME) =>
  shop.services.orders.quote(buyer && (await shop.fresh(buyer)), { items: shop.linesOf(basket), to });
const total = () => shop.store.orders.count();

describe('R1 stock at checkout', () => {
  it('sells the exact last piece, and not one more', async () => {
    const product = await shop.sell({ stock: 3 });
    const buyer = await shop.as('customer');
    expect(await refusal(shop.buy(buyer, [[product, 4]]))).toEqual(['OUT_OF_STOCK']);
    await shop.buy(buyer, [[product, 3]]);
    expect(await refusal(shop.buy(buyer, [[product, 1]]))).toEqual(['OUT_OF_STOCK']);
    expect([await shop.stockOf(product), await shop.shelfOf(product)]).toEqual([0, 0]);
  });

  it('takes nothing when one line is short, and names every short line', async () => {
    const plenty = await shop.sell({ name: 'Brown Onion', stock: 10 });
    const short = await shop.sell({ name: 'Broccoli', stock: 2 });
    const gone = await shop.sell({ name: 'Avocado', stock: 0 });
    const work = shop.buy(await shop.as('customer'), [
      [plenty, 1],
      [short, 3],
      [gone, 1],
    ]);
    const { code, details } = await work.catch((error) => error);
    expect([code, details.items]).toEqual([
      'OUT_OF_STOCK',
      [
        { productId: idOf(short), name: 'Broccoli', available: 2 },
        { productId: idOf(gone), name: 'Avocado', available: 0 },
      ],
    ]);
    expect([await shop.stockOf(plenty), await total()]).toEqual([10, 0]);
  });

  it('does not sell a draft, and does not tell its name', async () => {
    const draft = await shop.draft(await shop.farmer(), { name: 'Secret Fruit' });
    const { details } = await shop.buy(await shop.as('customer'), [[draft, 1]]).catch((error) => error);
    expect(details.items).toEqual([{ productId: idOf(draft), name: 'This product', available: 0 }]);
  });

  it('gives the last one to one of two calls that overlap', async () => {
    const product = await shop.sell({ stock: 1 });
    const [first, second] = [await shop.as('customer'), await shop.as('customer')];
    const answers = await together(shop.buy(first, [[product, 1]]), shop.buy(second, [[product, 1]]));
    expect(answers).toEqual(['OUT_OF_STOCK', 'ok']);
    expect(await shop.stockOf(product)).toBe(0);
  });
});

describe('R1 the same order sent twice', () => {
  const again = { key: 'my-order-1' };

  it('answers a repeat with the first order and takes the stock once', async () => {
    const product = await shop.sell({ stock: 5 });
    const buyer = await shop.as('customer');
    const first = await shop.checkout(buyer, [[product, 2]], again);
    const second = await shop.checkout(buyer, [[product, 2]], again);
    expect([first.created, second.created, second.order]).toEqual([true, false, first.order]);
    expect(await shop.stockOf(product)).toBe(3);
  });

  it('refuses the same key for a different basket, and names the order that exists', async () => {
    const product = await shop.sell();
    const buyer = await shop.as('customer');
    const order = await shop.buy(buyer, [[product, 1]], again);
    const { code, details } = await shop.buy(buyer, [[product, 2]], again).catch((error) => error);
    expect([code, details.order]).toEqual(['ORDER_EXISTS', { id: idOf(order), number: order.number }]);
  });

  it('keeps the keys of two customers apart', async () => {
    const product = await shop.sell();
    for (let count = 0; count < 2; count += 1) {
      await shop.buy(await shop.as('customer'), [[product, 1]], again);
    }
    expect(await total()).toBe(2);
  });

  it('knows the order again when only the total is new since', async () => {
    const product = await shop.sell({ stock: 50 });
    const buyer = await shop.as('customer');
    await shop.services.memberships.save(buyer, true);
    const delivery = await shop.openTime();
    const totalNow = async () => (await quote(buyer, [[product, 1]])).ways[0].totalCents;
    const send = (expectedCents) =>
      shop.checkout(buyer, [[product, 1]], { ...again, delivery, expectedCents });
    const before = await totalNow();
    const first = await send(before);
    const after = await totalNow();
    const repeat = await send(after);
    expect(after).toBeLessThan(before);
    expect([repeat.created, idOf(repeat.order)]).toEqual([false, idOf(first.order)]);
  });
});

describe('R2 what the customer pays', () => {
  it('is the price of the shop, and stays in the order when the price changes', async () => {
    const farmer = await shop.farmer();
    const product = await shop.sell({ farmCents: 4_04 }, farmer);
    const buyer = await shop.as('customer');
    const order = await shop.buy(buyer, [[product, 3]]);
    await shop.services.products.edit(farmer, idOf(product), { farmCents: 900_00 });

    const later = await shop.services.orders.getOwn(buyer, idOf(order));

    expect(later).toMatchObject({ goodsCents: 14_55, deliveryCents: 4_90, totalCents: 19_45 });
    expect(later.items[0]).toMatchObject({ priceCents: 4_85, quantity: 3, lineCents: 14_55 });
  });

  it.each([
    ['five cents below $80', 66_62, 79_95, 4_90],
    ['exactly $80', 66_66, 80_00, 0],
  ])('is the same in the quote and in the order: %s', async (_name, farmCents, goodsCents, deliveryCents) => {
    const product = await shop.sell({ farmCents });
    const buyer = await shop.as('customer');
    const costs = { deliveryCents, transferCents: 0, totalCents: goodsCents + deliveryCents };
    expect(await quote(buyer, [[product, 1]])).toMatchObject({
      goodsCents,
      ways: [{ kind: 'near', ...costs }],
    });
    expect(await shop.buy(buyer, [[product, 1]])).toMatchObject({ goodsCents, ...costs });
  });

  it.each(['priceCents', 'lineCents'])('is never %s from the browser', (field) => {
    const { error } = input.quote.safeParse({ items: [{ productId: UNKNOWN_ID, quantity: 1, [field]: 1 }] });
    expect(error.issues).toMatchObject([{ code: 'unrecognized_keys', keys: [field] }]);
  });

  it('is asked again when it is not the total that the customer saw', async () => {
    const product = await shop.sell({ stock: 5 });
    const buyer = await shop.as('customer');
    const [{ totalCents }] = (await quote(buyer, [[product, 1]])).ways;
    const send = (expectedCents) => shop.buy(buyer, [[product, 1]], { expectedCents });
    expect(await refusal(send(totalCents - 1))).toEqual(['PRICE_CHANGED']);
    expect(await refusal(send(totalCents + 1))).toEqual(['PRICE_CHANGED']);
    expect(await shop.stockOf(product)).toBe(5);
    expect((await send(totalCents)).totalCents).toBe(totalCents);
  });

  it('costs more the further away the home is', async () => {
    const product = await shop.sell();
    const cost = async (to) => (await quote(null, [[product, 1]], to)).ways[0].deliveryCents;
    const far = await cost({ city: 'Southport', postalCode: '4215' });
    expect([await cost(HOME), far > 4_90]).toEqual([4_90, true]);
  });

  it.each([
    ['a pin in another city', { pin: { lat: -28.0, lng: 153.4 } }, 'address.pin'],
    ['a postcode we do not serve', { city: 'Sydney', postalCode: '2000' }, 'address.postalCode'],
    ['a suburb with a wrong postcode', { city: 'Southport' }, 'address.city'],
  ])('needs a real place, so it refuses %s', async (_name, changes, field) => {
    const product = await shop.sell();
    const work = shop.buy(await shop.as('customer'), [[product, 1]], { address: addressInput(changes) });
    expect(await refusal(work)).toEqual(['VALIDATION', field]);
  });
});

describe('R2 bulk prices for restaurants', () => {
  const bulk = { stock: 60, farmCents: 300, bulk: { from: 10, farmCents: 250 } };
  it.each([
    ['restaurant', 9, 360],
    ['restaurant', 10, 275],
    ['customer', 10, 360],
  ])('a %s who takes %i pays %i for each', async (role, quantity, priceCents) => {
    const product = await shop.sell(bulk);
    const buyer = role === 'restaurant' ? await shop.restaurant() : await shop.as(role);
    expect((await shop.buy(buyer, [[product, quantity]])).goodsCents).toBe(priceCents * quantity);
  });

  it('are for a business that we know', async () => {
    const product = await shop.sell(bulk);
    expect(await refusal(shop.buy(await shop.as('restaurant'), [[product, 10]]))).toEqual(['CONFLICT']);
  });
});

describe('R2 Buttercup Plus', () => {
  const DAY = 24 * 60 * 60 * 1000;
  async function member() {
    const product = await shop.sell({ farmCents: 3600, stock: 50 });
    const buyer = await shop.as('customer');
    await shop.services.memberships.save(buyer, true);
    return { buyer, order: () => shop.buy(buyer, [[product, 1]]) };
  }
  const cancel = (buyer, order) => shop.services.orders.cancelOwn(buyer, idOf(order));

  it('asks for the fee once in 30 days', async () => {
    const { order } = await member();
    const fees = [(await order()).plusCents, (await order()).plusCents];
    shop.time.now = new Date(shop.time.now.getTime() + 30 * DAY - 60_000);
    fees.push((await order()).plusCents);
    shop.time.now = new Date(shop.time.now.getTime() + 60_000);
    fees.push((await order()).plusCents);
    expect(fees).toEqual([9_90, 0, 0, 9_90]);
  });

  it('moves the fee to the next order when the first one is cancelled', async () => {
    const { buyer, order } = await member();
    await cancel(buyer, await order());
    expect((await order()).plusCents).toBe(9_90);
  });

  it('keeps the order with the fee while another one uses it', async () => {
    const { buyer, order } = await member();
    const [first, second] = [await order(), await order()];
    expect(second.deliveryCents).toBe(0);
    await expect(cancel(buyer, first)).rejects.toThrow(second.number);
    await cancel(buyer, second);
    expect((await cancel(buyer, first)).status).toBe('cancelled');
  });

  it('does not take away a month that was paid later', async () => {
    const { buyer, order } = await member();
    const paid = await order();
    const later = new Date('2026-07-01T00:00:00Z');
    await shop.store.users.update({ _id: buyer._id }, { $set: { 'plus.until': later } });
    await cancel(buyer, paid);
    expect((await shop.fresh(buyer)).plus.until).toEqual(later);
  });
});

describe('R17 how much fits into one order', () => {
  it('is 50 of one product at home, and 500 in a restaurant', async () => {
    const product = await shop.sell({ stock: 600 });
    const [home, restaurant] = [await shop.as('customer'), await shop.restaurant()];
    expect(await refusal(shop.buy(home, [[product, 51]]))).toEqual(['VALIDATION', 'items']);
    expect((await shop.buy(home, [[product, 50]])).items[0].quantity).toBe(50);
    expect((await shop.buy(restaurant, [[product, 500]])).items[0].quantity).toBe(500);
  });

  it('takes 500 pieces together, and not 501', async () => {
    const [big, small] = [await shop.sell({ stock: 600 }), await shop.sell({ name: 'Lime' })];
    const buyer = await shop.restaurant();
    const send = (many) =>
      shop.buy(buyer, [
        [big, many],
        [small, 1],
      ]);
    expect(await refusal(send(500))).toEqual(['VALIDATION', 'items']);
    expect((await send(499)).items).toHaveLength(2);
  });

  it('takes a basket of 50 products', async () => {
    const products = [];
    for (let index = 0; index < 50; index += 1) products.push(await shop.sell({ name: `Apple ${index}` }));
    const order = await shop.buy(
      await shop.as('customer'),
      products.map((product) => [product, 1]),
    );
    expect(order.items).toHaveLength(50);
  });

  it.each([
    [7, false],
    [8, true],
    [100, true],
    [101, false],
  ])('a key of %i letters is fine: %s', (length, isFine) => {
    expect(input.idempotencyKey.safeParse('k'.repeat(length)).success).toBe(isFine);
  });

  it('a key is never missing, and has no sign that means something elsewhere', () => {
    for (const key of [undefined, '', 'key with spaces', 'my.order.1', 'my-order-1\n']) {
      expect(input.idempotencyKey.safeParse(key).success).toBe(false);
    }
  });
});
