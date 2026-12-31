import { describe, expect, it } from 'vitest';
import { addressInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const LAST_DAY = '2026-05-05';
const HOME = { city: 'New Farm', postalCode: '4005' };

/** Customers live next to Brisbane. The Gold Coast warehouse is the next one. */
async function twoCities({ here, there }) {
  const coast = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
  const product = await world.sell({ stock: here });
  if (there > 0) await world.count(product, there, coast);
  return { coast, product, customer: await world.as('customer') };
}
const quote = async (client, product, quantity, to = HOME) =>
  (await client.post('/orders/quote', { items: [{ productId: product.id, quantity }], to })).data;
const choose = ({ kind, warehouse, from }) => ({ kind, warehouseId: warehouse.id, fromId: from?.id ?? null });

describe('R12 which warehouse brings the food', () => {
  it('takes the nearest one when it has everything', async () => {
    const { product, customer } = await twoCities({ here: 10, there: 10 });
    const { ways, missing } = await quote(customer, product, 3);
    expect([ways.map(({ kind }) => kind), missing]).toEqual([['near'], []]);
  });

  it('refuses a straight order when the nearest one lacks something, and takes nothing', async () => {
    const { coast, product, customer } = await twoCities({ here: 2, there: 10 });
    const { status, error } = await world.buy(customer, [[product, 5]]);
    expect([status, error.code]).toEqual([409, 'OUT_OF_STOCK']);
    expect(error.items).toMatchObject([{ productId: product.id, available: 2 }]);
    expect([await world.shelfOf(product), await world.shelfOf(product, coast)]).toEqual([2, 10]);
  });

  it('offers the next warehouse and a transfer, each with its own price and first day', async () => {
    const { product, customer } = await twoCities({ here: 2, there: 10 });
    const { ways, missing, goodsCents, plusCents } = await quote(customer, product, 5);
    const [next, transfer] = ways;

    expect(missing).toMatchObject([{ wanted: 5, here: 2 }]);
    expect([next.kind, transfer.kind]).toEqual(['next', 'transfer']);
    expect(next.km).toBeGreaterThan(transfer.km);
    expect(next.deliveryCents).toBeGreaterThan(transfer.deliveryCents);
    expect([next.transferCents, transfer.transferCents > 0]).toEqual([0, true]);
    for (const way of ways) {
      expect(way.totalCents).toBe(goodsCents + way.deliveryCents + way.transferCents + plusCents);
    }
    const firstDay = (way) => way.days.find(({ windows }) => windows.some(({ open }) => open)).day;
    expect(firstDay(transfer) > firstDay(next)).toBe(true);
  });

  it.each([
    ['next', 0],
    ['transfer', 1],
  ])('charges in the order what the quote said, for the way %s', async (_name, index) => {
    const { product, customer } = await twoCities({ here: 2, there: 10 });
    const way = (await quote(customer, product, 5)).ways[index];
    const answer = await world.buy(customer, [[product, 5]], {
      way: choose(way),
      delivery: { day: LAST_DAY, window: '14-17' },
    });
    expect([answer.status, answer.data.totalCents]).toEqual([201, way.totalCents]);
  });

  it('says so when the stock changed after the customer chose', async () => {
    const { coast, product, customer } = await twoCities({ here: 2, there: 10 });
    const [next] = (await quote(customer, product, 5)).ways;
    await world.count(product, -8, coast);
    await world.count(product, 3);
    const more = { way: choose(next), delivery: { day: LAST_DAY, window: '14-17' } };
    expect((await world.buy(customer, [[product, 5]], more)).error.code).toBe('WAY_CHANGED');
  });

  it('gives the last item in a warehouse to one of two buyers', async () => {
    const { product, customer } = await twoCities({ here: 1, there: 0 });
    const other = await world.as('customer');
    const answers = await Promise.all([customer, other].map((buyer) => world.buy(buyer, [[product, 1]])));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await world.shelfOf(product)).toBe(0);
  });

  it('costs more the further away the home is', async () => {
    const product = await world.sell({ stock: 10 });
    const cost = async (to) => (await quote(world.guest(), product, 1, to)).ways[0].deliveryCents;
    const near = await cost(HOME);
    const far = await cost({ city: 'Southport', postalCode: '4215' });
    expect([near, far > near]).toEqual([490, true]);
  });

  it.each([
    ['a pin in another city', { pin: { lat: -28.0, lng: 153.4 } }, 'address.pin'],
    ['a postcode we do not serve', { city: 'Sydney', postalCode: '2000' }, 'address.postalCode'],
    ['a suburb with a wrong postcode', { city: 'Southport' }, 'address.city'],
  ])('refuses %s, because the distance decides the price', async (_name, changes, field) => {
    const product = await world.sell();
    const address = addressInput(changes);
    const { status, error } = await world.buy(await world.as('customer'), [[product, 1]], { address });
    expect([status, Object.keys(error.fields)]).toEqual([400, [field]]);
  });
});

describe('R12 goods on the move', () => {
  async function ordered() {
    const cities = await twoCities({ here: 2, there: 10 });
    const way = (await quote(cities.customer, cities.product, 5)).ways[1];
    const { data: order } = await world.buy(cities.customer, [[cities.product, 5]], {
      way: choose(way),
      delivery: { day: LAST_DAY, window: '14-17' },
    });
    const employee = await world.as('employee');
    const { data: transfers } = await employee.get('/staff/transfers');
    return { ...cities, order, employee, transfer: transfers[0] };
  }

  it('moves only what is missing, and the order waits for it', async () => {
    const { coast, product, order, employee, transfer } = await ordered();
    expect(transfer).toMatchObject({ status: 'planned', items: [{ productId: product.id, quantity: 3 }] });
    expect([await world.shelfOf(product), await world.shelfOf(product, coast)]).toEqual([0, 7]);

    await employee.post(`/staff/orders/${order.id}/status`, { status: 'processing' });
    expect((await world.planRun([order])).status).toBe(409);

    await employee.post(`/staff/transfers/${transfer.id}/send`);
    const items = [{ productId: product.id, quantity: 3 }];
    expect((await employee.post(`/staff/transfers/${transfer.id}/receive`, { items })).status).toBe(200);
    expect((await world.planRun([order])).status).toBe(201);
  });

  it('cannot be cancelled by staff while a customer waits for it', async () => {
    const { employee, transfer, order } = await ordered();
    const { status, error } = await employee.post(`/staff/transfers/${transfer.id}/cancel`);
    expect([status, error.message]).toEqual([409, expect.stringContaining(order.number)]);
  });

  it('puts everything back where it lies when the customer cancels', async () => {
    const { coast, product, customer, order } = await ordered();
    expect((await customer.post(`/orders/${order.id}/cancel`)).status).toBe(200);
    expect([await world.shelfOf(product), await world.shelfOf(product, coast)]).toEqual([2, 10]);
  });

  it('counts what a farmer brings only when staff have counted it', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 0 }, farmer);
    const employee = await world.as('employee');
    const items = [{ productId: product.id, quantity: 30 }];
    const body = { warehouseId: world.home.id, day: '2026-05-02', items };
    const { data: delivery } = await farmer.post('/farm/deliveries', body);
    expect(await world.stockOf(product)).toBe(0);

    const counted = { items: [{ productId: product.id, quantity: 28 }] };
    const receive = () => employee.post(`/staff/transfers/${delivery.id}/receive`, counted);
    const answers = await Promise.all([receive(), receive()]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await world.stockOf(product)).toBe(28);
  });

  it('refuses more than was sent, and the goods of another farm', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 0 }, farmer);
    const items = [{ productId: product.id, quantity: 5 }];
    const body = { warehouseId: world.home.id, day: '2026-05-02', items };
    const { data: delivery } = await farmer.post('/farm/deliveries', body);
    const tooMany = { items: [{ productId: product.id, quantity: 6 }] };
    const answer = await (
      await world.as('employee')
    ).post(`/staff/transfers/${delivery.id}/receive`, tooMany);
    expect(answer.status).toBe(400);
    expect((await (await world.farmer()).post('/farm/deliveries', body)).status).toBe(400);
  });
});
