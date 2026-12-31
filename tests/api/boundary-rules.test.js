import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, addressInput, farmInput, productInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();

/** [status, the message of this field], so a test sees both at once. */
const saysAbout = ({ status, error }, field) => [status, error?.fields?.[field]];

describe('R17 the days for a farm delivery', () => {
  /** Signs in at this moment, because a session ends after a while. */
  async function announcer(now = '2026-05-01T09:30:00+10:00') {
    world.time.now = new Date(now);
    const farmer = await world.farmer();
    const { id: productId } = await world.sell({}, farmer);
    return (day, quantity = 1) =>
      farmer.post('/farm/deliveries', { warehouseId: world.home.id, day, items: [{ productId, quantity }] });
  }
  const REFUSED = [400, 'Choose today or a day in the next 60 days'];

  it.each([
    ['yesterday', '2026-04-30', REFUSED],
    ['today', '2026-05-01', [201, undefined]],
    ['the last day', '2026-06-30', [201, undefined]],
    ['one day later', '2026-07-01', REFUSED],
    ['a year with a typing mistake', '9999-05-01', REFUSED],
  ])('%s, %s', async (_name, day, expected) => {
    const announce = await announcer();
    expect(saysAbout(await announce(day), 'day')).toEqual(expected);
  });

  it('change at midnight in Brisbane, not at midnight in London', async () => {
    const announce = await announcer('2026-05-01T23:59:59.999+10:00');
    expect([(await announce('2026-05-01')).status, (await announce('2026-07-01')).status]).toEqual([
      201, 400,
    ]);
    world.time.now = new Date('2026-05-02T00:00:00+10:00');
    expect([(await announce('2026-05-01')).status, (await announce('2026-07-01')).status]).toEqual([
      400, 201,
    ]);
  });

  it('know 29 February in a leap year only', async () => {
    const inLeapYear = await announcer('2028-02-01T09:00:00+10:00');
    expect((await inLeapYear('2028-02-29')).status).toBe(201);
    const inNormalYear = await announcer('2027-02-01T09:00:00+10:00');
    expect(saysAbout(await inNormalYear('2027-02-29'), 'day')).toEqual([
      400,
      'Use a real date like 2026-01-31',
    ]);
  });

  it('take 2,000 packs of a product, and not one more', async () => {
    const announce = await announcer();
    expect((await announce('2026-05-01', 2000)).status).toBe(201);
    const answer = await announce('2026-05-01', 2001);
    expect(saysAbout(answer, 'items.0.quantity')).toEqual([400, 'Enter a whole number from 1 to 2,000']);
  });
});

describe('R17 limits that need two fields', () => {
  it.each([
    ['one cent less for many', { from: 10, farmCents: 299 }, 201, undefined],
    ['the same price for many', { from: 10, farmCents: 300 }, 400, 'bulk.farmCents'],
    ['one cent more for many', { from: 10, farmCents: 301 }, 400, 'bulk.farmCents'],
    ['a number without its price', { from: 10 }, 400, 'bulk.farmCents'],
    ['a price without its number', { farmCents: 200 }, 400, 'bulk.from'],
  ])('bulk: %s', async (_name, bulk, status, field) => {
    const farmer = await world.farmer();
    const answer = await farmer.post('/farm/products', productInput({ farmCents: 300, bulk }));
    expect([answer.status, ...Object.keys(answer.error?.fields ?? {})]).toEqual(
      field ? [status, field] : [status],
    );
  });

  it('bulk: takes the highest price, and one cent less for many', async () => {
    const farmer = await world.farmer();
    const input = productInput({ farmCents: 100_000, bulk: { from: 5, farmCents: 99_999 } });
    expect((await farmer.post('/farm/products', input)).status).toBe(201);
  });

  it('bulk: compares a new price with the one for many that is saved', async () => {
    const farmer = await world.farmer();
    const input = productInput({ farmCents: 300, bulk: { from: 10, farmCents: 200 } });
    const { data } = await farmer.post('/farm/products', input);
    const change = (farmCents) => farmer.patch(`/farm/products/${data.id}`, { farmCents });
    expect([(await change(201)).status, (await change(200)).status]).toEqual([200, 400]);
  });

  it.each([
    ['both', { food: 'banana', packAmount: 1000 }, 201],
    ['neither', { food: null, packAmount: null }, 201],
    ['a food without its amount', { food: 'banana', packAmount: null }, 400],
    ['an amount without its food', { food: null, packAmount: 1000 }, 400],
  ])('food and pack: %s', async (_name, changes, status) => {
    const farmer = await world.farmer();
    const answer = await farmer.post('/farm/products', productInput(changes));
    expect([answer.status, ...Object.keys(answer.error?.fields ?? {})]).toEqual(
      status === 400 ? [400, 'packAmount'] : [201],
    );
  });
});

describe('R17 limits that need the data', () => {
  it('sells the exact last piece, and not one more', async () => {
    const product = await world.sell({ stock: 3 });
    const customer = await world.as('customer');
    const quantities = [4, 3, 1];
    const answers = [];
    for (const quantity of quantities)
      answers.push((await world.buy(customer, [[product, quantity]])).status);
    expect(answers).toEqual([409, 201, 409]);
    expect(await world.stockOf(product)).toBe(0);
  });

  it('takes a basket of 50 products', async () => {
    const products = [];
    for (let index = 0; index < 50; index += 1) products.push(await world.sell({ name: `Apple ${index}` }));
    const { status, data } = await world.buy(
      await world.as('customer'),
      products.map((product) => [product, 1]),
    );
    expect([status, data.items.length]).toEqual([201, 50]);
  });

  it('takes 500 pieces in one order, and not 501', async () => {
    const [big, small] = [await world.sell({ stock: 600 }), await world.sell({ name: 'Lime' })];
    const restaurant = await world.restaurant();
    const more = await world.buy(restaurant, [
      [big, 500],
      [small, 1],
    ]);
    expect(saysAbout(more, 'items')).toEqual([400, 'One order can have at most 500 items']);
    const exact = await world.buy(restaurant, [
      [big, 499],
      [small, 1],
    ]);
    expect(exact.status).toBe(201);
  });

  /** Accepted orders for one delivery time, each for its own door. */
  async function accepted(buyer, product, quantities) {
    const orders = [];
    for (const [index, quantity] of quantities.entries()) {
      const address = addressInput({ name: `Door ${index}` });
      const { data } = await world.buy(buyer, [[product, quantity]], { address });
      await world.advance(data, 'processing');
      orders.push(data);
    }
    return orders;
  }

  it('puts 16 orders on a lorry, and not 17', async () => {
    const product = await world.sell({ stock: 100 });
    const orders = await accepted(await world.as('customer'), product, Array(17).fill(1));
    const answer = await world.planRun(orders);
    expect(saysAbout(answer, 'orderIds')).toEqual([400, 'Choose 1 to 16']);
    const { status, run } = await world.planRun(orders.slice(0, 16));
    expect([status, run.stops.length]).toEqual([201, 17]);
  });

  it('counts the room and not only the orders: a large one takes two places', async () => {
    const product = await world.sell({ stock: 2_100 });
    // 125 pieces are one place, and 126 are two.
    const orders = await accepted(await world.restaurant(), product, [...Array(15).fill(125), 126]);
    const { status, error } = await world.planRun(orders);
    expect([status, error.message]).toEqual([409, 'These orders need 17 places. This vehicle has 16.']);
    expect((await world.planRun(orders.slice(0, 15))).status).toBe(201);
  });

  it('gives a delivery time 20 places in each warehouse, and not 21', async () => {
    const product = await world.sell({ stock: 2600 });
    const restaurant = await world.restaurant();
    const delivery = await world.openTime();
    for (let index = 0; index < 5; index += 1)
      expect((await world.buy(restaurant, [[product, 500]], { delivery })).status).toBe(201);
    const { status, error } = await world.buy(restaurant, [[product, 1]], { delivery });
    expect([status, error.code]).toEqual([409, 'SLOT_FULL']);
  });

  it('fills a shelf up to 100,000, in steps of at most 2,000', async () => {
    const product = await world.sell({ stock: 98_000 });
    expect((await world.count(product, 2_000)).status).toBe(200);
    expect((await world.count(product, 1)).status).toBe(409);
    expect(await world.stockOf(product)).toBe(100_000);
  });

  it.each([
    [7, 400],
    [8, 201],
    [100, 201],
    [101, 400],
  ])('an order with a key of %i letters answers %i', async (length, status) => {
    const product = await world.sell();
    const answer = await world.buy(await world.as('customer'), [[product, 1]], { key: 'k'.repeat(length) });
    expect(answer.status).toBe(status);
  });
});

describe('R17 texts come back as they were typed', () => {
  const HTML = '<script>alert("1")</script> & O\'Brien, Zoë 🍎';

  it('as plain text, and never as a page', async () => {
    const farmer = await world.farmer({ name: HTML, story: `${HTML}\n\nA second paragraph.` });
    const data = await world.sell({ name: HTML, description: HTML }, farmer);
    const { headers, data: farm } = await world.guest().get(`/farms/${farmer.user.id}`);
    expect([data.name, data.description, farm.name]).toEqual([HTML, HTML, HTML]);
    expect(farm.story).toBe(`${HTML}\n\nA second paragraph.`);
    expect(headers.get('content-type')).toMatch(/^application\/json/);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('without the spaces around them', async () => {
    const farmer = await world.as('farmer');
    const { data } = await farmer.put('/farm', farmInput({ name: '  Zoë  ' }));
    expect(data.name).toBe('Zoë');
  });

  it('a page number that is sent twice is refused, not guessed', async () => {
    const answer = await world.guest().get(`/products/${UNKNOWN_ID}/reviews?page=1&page=2`);
    expect(saysAbout(answer, 'page')).toEqual([400, 'This must be text']);
  });
});
