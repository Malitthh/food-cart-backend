import { describe, expect, it } from 'vitest';
import * as input from '../../src/schemas/input.js';
import { newRun } from '../../src/schemas/runs.js';
import { UNKNOWN_ID, addressInput, farmInput, productInput } from '../support/data.js';
import { idOf, refusal, useShop } from '../support/shop.js';

// Limits that need two fields, a date or the stock. The ones of a single field are in schemas/limits.test.js.
const shop = useShop();
const problems = (schema, value) =>
  schema.safeParse(value).error?.issues.map(({ path }) => path.join('.')) ?? [];

describe('R17 the days for a farm delivery', () => {
  async function announcer(now) {
    shop.time.now = new Date(now);
    const farmer = await shop.farmer();
    const items = shop.linesOf([[await shop.sell({}, farmer), 1]]);
    return (day) => {
      const delivery = input.farmDelivery.parse({ warehouseId: idOf(shop.home), day, items });
      return shop.services.transfers.announce(farmer, delivery).then(
        ({ status }) => status,
        ({ code }) => code,
      );
    };
  }

  it('change at midnight in Brisbane, not at midnight in London', async () => {
    const announce = await announcer('2026-05-01T23:59:59.999+10:00');
    const ask = async () => [await announce('2026-05-01'), await announce('2026-07-01')];
    expect(await ask()).toEqual(['on-the-way', 'VALIDATION']);
    shop.time.now = new Date('2026-05-02T00:00:00+10:00');
    expect(await ask()).toEqual(['VALIDATION', 'on-the-way']);
  });

  it('know 29 February in a leap year only', async () => {
    const announce = await announcer('2028-02-01T09:00:00+10:00');
    expect(await announce('2028-02-29')).toBe('on-the-way');
    const inNormalYear = {
      warehouseId: UNKNOWN_ID,
      day: '2027-02-29',
      items: [{ productId: UNKNOWN_ID, quantity: 1 }],
    };
    expect(problems(input.farmDelivery, inNormalYear)).toEqual(['day']);
  });
});

describe('R17 limits that need two fields', () => {
  it.each([
    ['one cent less for many', 300, { from: 10, farmCents: 299 }, []],
    ['the same price for many', 300, { from: 10, farmCents: 300 }, ['bulk.farmCents']],
    ['one cent more for many', 300, { from: 10, farmCents: 301 }, ['bulk.farmCents']],
    ['the highest price', 100_000, { from: 5, farmCents: 99_999 }, []],
  ])('bulk: %s', async (_name, farmCents, bulk, fields) => {
    const work = shop.draft(await shop.farmer(), { farmCents, bulk });
    if (fields.length > 0) expect(await refusal(work)).toEqual(['VALIDATION', ...fields]);
    else expect((await work).bulk).toMatchObject(bulk);
  });

  it.each([
    ['a number without its price', { from: 10 }, 'bulk.farmCents'],
    ['a price without its number', { farmCents: 200 }, 'bulk.from'],
  ])('bulk: %s', (_name, bulk, field) => {
    expect(problems(input.newProduct, productInput({ bulk }))).toEqual([field]);
  });

  it.each([
    ['both', { food: 'banana', packAmount: 1000 }, []],
    ['neither', { food: null, packAmount: null }, []],
    ['a food without its amount', { food: 'banana', packAmount: null }, ['packAmount']],
    ['an amount without its food', { food: null, packAmount: 1000 }, ['packAmount']],
  ])('food and pack: %s', (_name, changes, fields) => {
    expect(problems(input.newProduct, productInput(changes))).toEqual(fields);
  });
});

describe('R17 how much one run and one delivery time can hold', () => {
  /** Accepted orders for one delivery time, each for its own door. */
  async function accepted(buyer, product, quantities) {
    const orders = [];
    for (const [index, quantity] of quantities.entries()) {
      const address = addressInput({ name: `Door ${index}` });
      const order = await shop.buy(buyer, [[product, quantity]], { address });
      await shop.advance(order, 'processing');
      orders.push(order);
    }
    return orders;
  }

  it('is 16 orders on a lorry, and not 17', async () => {
    const product = await shop.sell({ stock: 100 });
    const orders = await accepted(await shop.as('customer'), product, Array(17).fill(1));
    const chosen = { day: '2026-05-01', window: '14-17', driverId: UNKNOWN_ID, vehicleId: UNKNOWN_ID };
    expect(problems(newRun, { ...chosen, orderIds: orders.map(idOf) })).toEqual(['orderIds']);
    expect((await shop.planRun(orders.slice(0, 16))).run.stops).toHaveLength(17);
  });

  it('counts the room and not only the orders: a large one takes two places', async () => {
    const product = await shop.sell({ stock: 2_100 });
    // 125 pieces are one place, and 126 are two.
    const orders = await accepted(await shop.restaurant(), product, [...Array(15).fill(125), 126]);
    const tooMany = 'These orders do not fit. Plan two runs.';
    await expect(shop.planRun(orders)).rejects.toThrow(tooMany);
    expect((await shop.planRun(orders.slice(0, 15))).run.status).toBe('planned');
  });

  it('is 20 places in each warehouse, and not 21', async () => {
    const product = await shop.sell({ stock: 2600 });
    const restaurant = await shop.restaurant();
    const delivery = await shop.openTime();
    for (let index = 0; index < 5; index += 1) await shop.buy(restaurant, [[product, 500]], { delivery });
    expect(await refusal(shop.buy(restaurant, [[product, 1]], { delivery }))).toEqual(['SLOT_FULL']);
  });

  it('offers only a delivery time with room for the whole basket', async () => {
    const product = await shop.sell({ stock: 500 });
    const buyer = await shop.restaurant();
    const delivery = await shop.openTime();
    await shop.buy(buyer, [[product, 1]], { delivery });
    await shop.store.deliverySlots.update({}, { $set: { taken: 18 } });
    const isOpen = async (quantity) => {
      const asked = {
        items: shop.linesOf([[product, quantity]]),
        to: { city: 'New Farm', postalCode: '4005' },
      };
      const [{ days }] = (await shop.services.orders.quote(buyer, asked)).ways;
      const { windows } = days.find(({ day }) => day === delivery.day);
      return windows.find(({ window }) => window === delivery.window).open;
    };
    expect([await isOpen(200), await isOpen(400)]).toEqual([true, false]);
  });

  it('does not turn a van with a planned run into a bike', async () => {
    const [order] = await accepted(await shop.as('customer'), await shop.sell(), [1]);
    const vehicle = await shop.addVehicle({ type: 'van' });
    await shop.planRun([order], { vehicle });
    const change = shop.services.vehicles.edit(await shop.as('admin'), idOf(vehicle), { type: 'bike' });
    expect(await refusal(change)).toEqual(['CONFLICT']);
  });
});

describe('R17 how much a shelf can hold', () => {
  it('is 100,000, and not one more', async () => {
    const product = await shop.sell({ stock: 98_000 });
    await shop.count(product, 2_000);
    expect(await refusal(shop.count(product, 1))).toEqual(['CONFLICT']);
    expect(await shop.stockOf(product)).toBe(100_000);
  });
});

describe('R17 texts stay as they were typed', () => {
  const HTML = '<script>alert("1")</script> & O\'Brien, Zoë 🍎';

  it('letter by letter, without the spaces around them', async () => {
    const story = `${HTML}\n\nA second paragraph.`;
    const farmer = await shop.farmer({ name: `  ${HTML} `, story });
    const product = await shop.sell({ name: HTML, description: HTML }, farmer);
    const farm = await shop.services.farms.getFromShop(idOf(farmer));
    expect([product.name, product.description, farm.name, farm.story]).toEqual([HTML, HTML, HTML, story]);
    expect(problems(input.farm, farmInput({ name: '     ' }))).toEqual(['name']);
  });

  it('a page number that is sent twice is refused, not guessed', () => {
    expect(problems(input.pageQuery, { page: ['1', '2'] })).toEqual(['page']);
  });
});
