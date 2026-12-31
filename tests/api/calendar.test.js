import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/rules/days.js';
import { UNKNOWN_ID, addressInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

// Friday 1 May 2026, 9:30 in the morning.
const TODAY = '2026-05-01';
const world = useWorld();
const read = async (person, query = '') => (await person.get(`/calendar?${query}`)).data;
const entriesOf = async (person, query) => (await read(person, query)).entries;
const idsOf = (entries) => entries.map(({ id }) => id).sort();
const ofKind = (entries, kind) => entries.filter((entry) => entry.kind === kind);

const bring = async (farmer, product, day, warehouseId = world.home.id) =>
  (
    await farmer.post('/farm/deliveries', {
      warehouseId,
      day,
      items: [{ productId: product.id, quantity: 5 }],
    })
  ).data;

/** Two farms, two buyers, two drivers: enough to see something that is not yours. */
async function busyShop() {
  const [farmer, otherFarmer] = [await world.farmer({ name: 'Own Farm' }), await world.farmer()];
  const product = await world.sell({}, farmer);
  const otherProduct = await world.sell({ name: 'Red Apple' }, otherFarmer);
  const [customer, restaurant] = [await world.as('customer'), await world.restaurant()];
  const { data: order } = await world.buy(customer, [[product, 1]]);
  const { data: otherOrder } = await world.buy(restaurant, [[otherProduct, 1]]);
  await world.advance(order, 'processing');
  await world.advance(otherOrder, 'processing');
  const planned = await world.planRun([order]);
  const other = await world.planRun([otherOrder]);
  const transfer = await bring(farmer, product, '2026-05-04');
  const otherTransfer = await bring(otherFarmer, otherProduct, '2026-05-05');
  return {
    ...{ farmer, otherFarmer, customer, restaurant, order, otherOrder, transfer, otherTransfer },
    ...{ run: planned.run, driver: planned.driver, otherRun: other.run, otherDriver: other.driver },
  };
}

async function finish(driver, run) {
  await driver.post(`/driver/runs/${run.id}/start`);
  for (const stop of run.stops.keys()) await driver.post(`/driver/runs/${run.id}/stops`, { stop });
}

async function payAll() {
  const admin = await world.as('admin');
  const paid = {};
  for (const { farm, payCents } of (await admin.get('/admin/payouts')).data) {
    const { data } = await admin.post(`/admin/payouts/${farm.id}`, { expectedCents: payCents });
    paid[farm.id] = data;
  }
  return paid;
}

describe('R3 the calendar shows only what is yours', () => {
  it('gives a driver the own runs', async () => {
    const { driver, run, otherDriver, otherRun, order } = await busyShop();
    expect(await entriesOf(driver)).toEqual([
      {
        kind: 'run',
        day: run.day,
        window: run.window,
        id: run.id,
        number: run.number,
        status: 'planned',
        warehouse: { id: world.home.id, name: 'Brisbane', town: 'New Farm' },
        driver: { id: driver.user.id, name: driver.user.name },
        plate: run.vehicle.plate,
        homes: 1,
        km: run.km,
      },
    ]);
    expect([run.day, run.window]).toEqual([order.delivery.day, order.delivery.window]);
    expect(idsOf(await entriesOf(otherDriver))).toEqual([otherRun.id]);
    expect(await entriesOf(await world.as('driver'))).toEqual([]);
  });

  it('gives a customer and a restaurant the own orders', async () => {
    const { customer, order, restaurant, otherOrder } = await busyShop();
    const { day, window } = order.delivery;
    const { id, number, totalCents } = order;
    expect(await entriesOf(customer)).toEqual([
      { kind: 'order', day, window, id, number, status: 'processing', totalCents },
    ]);
    expect(idsOf(await entriesOf(restaurant))).toEqual([otherOrder.id]);
    expect(await entriesOf(await world.as('customer'))).toEqual([]);
  });

  it('gives a farmer the own goods on their way, and the own payouts', async () => {
    const shop = await busyShop();
    const { farmer, otherFarmer, transfer, otherTransfer } = shop;
    await finish(shop.driver, shop.run);
    await finish(shop.otherDriver, shop.otherRun);
    const paid = await payAll();
    const farm = { id: farmer.user.id, name: 'Own Farm' };
    const { id: payoutId, cents } = paid[farm.id];

    expect(await entriesOf(farmer)).toEqual([
      {
        ...{ kind: 'payout', day: TODAY, window: null, id: payoutId, number: null, status: null },
        ...{ farm, cents },
      },
      {
        ...{ kind: 'transfer', day: '2026-05-04', window: null, id: transfer.id, number: transfer.number },
        status: 'on-the-way',
        from: { kind: 'farm', ...farm, town: 'New Farm' },
        warehouse: { id: world.home.id, name: 'Brisbane', town: 'New Farm' },
        products: 1,
      },
    ]);
    expect(idsOf(await entriesOf(otherFarmer))).toEqual(
      [otherTransfer.id, paid[otherFarmer.user.id].id].sort(),
    );
    expect(await entriesOf(await world.farmer())).toEqual([]);
  });

  it('opens nothing more for somebody who names a warehouse', async () => {
    const shop = await busyShop();
    const far = await world.warehouse({ name: 'Gold Coast', town: 'Molendinar', postalCode: '4214' });
    const foreign = await bring(
      shop.otherFarmer,
      { id: shop.otherOrder.items[0].productId },
      '2026-05-06',
      far.id,
    );
    expect(foreign.to.id).toBe(far.id);
    const at = (person, { id }) => entriesOf(person, `warehouseId=${id}`);

    expect(idsOf(await at(shop.farmer, world.home))).toEqual([shop.transfer.id]);
    expect(idsOf(await at(shop.driver, world.home))).toEqual([shop.run.id]);
    expect(idsOf(await at(shop.customer, world.home))).toEqual([shop.order.id]);
    for (const person of [shop.farmer, shop.driver, shop.customer]) expect(await at(person, far)).toEqual([]);
    expect(idsOf(await at(shop.otherFarmer, far))).toEqual([foreign.id]);
    expect(await at(shop.farmer, { id: UNKNOWN_ID })).toEqual([]);
  });

  it('gives an employee everything but the payouts, and an admin those too', async () => {
    const shop = await busyShop();
    await finish(shop.driver, shop.run);
    const paid = Object.values(await payAll()).map(({ id }) => id);
    const office = [shop.run, shop.otherRun, shop.transfer, shop.otherTransfer].map(({ id }) => id);
    const { day, window } = shop.order.delivery;
    const byStatus = { pending: 0, processing: 1, shipped: 0, delivered: 1, cancelled: 0 };
    const nobody = { id: null, number: null, status: null };

    for (const [role, more] of [
      ['employee', []],
      ['admin', paid],
    ]) {
      // prettier-ignore
      const entries = await entriesOf(await world.as(role));
      expect(ofKind(entries, 'orders')).toEqual([
        { kind: 'orders', day, window, ...nobody, byStatus, withoutRun: 0 },
      ]);
      expect(idsOf(entries.filter(({ kind }) => kind !== 'orders'))).toEqual([...office, ...more].sort());
    }
    expect(paid).toHaveLength(1);
  });

  it('keeps warehouses apart for staff', async () => {
    const shop = await busyShop();
    const far = await world.warehouse({ name: 'Gold Coast', town: 'Molendinar', postalCode: '4214' });
    const admin = await world.as('admin');
    expect(await entriesOf(admin, `warehouseId=${far.id}`)).toEqual([]);
    const items = [{ productId: shop.order.items[0].productId, quantity: 1 }];
    const move = { fromId: world.home.id, toId: far.id, items };
    const { data: moved } = await admin.post('/staff/transfers', move);
    expect(idsOf(await entriesOf(admin, `warehouseId=${far.id}`))).toEqual([moved.id]);

    const here = await entriesOf(admin, `warehouseId=${world.home.id}`);
    expect(ofKind(here, 'transfer')).toHaveLength(3);
    expect(ofKind(here, 'run')).toHaveLength(2);
    expect(ofKind(here, 'orders')).toHaveLength(1);
  });
});

describe('R11 the calendar', () => {
  it('names no customer, door, phone or email to anybody', async () => {
    const shop = await busyShop();
    const { line1, phone, name } = addressInput();
    const people = [shop.driver, shop.farmer, await world.as('employee'), await world.as('admin')];
    for (const person of people) {
      const text = JSON.stringify(await read(person));
      for (const secret of [line1, phone, name, shop.customer.user.name, shop.customer.user.email]) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toContain(shop.order.number);
    }
  });
});

describe('R7 the days of the calendar', () => {
  it('counts orders without a run, in the order of their time', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const time = await world.openTime();
    const tomorrow = { day: addDays(TODAY, 1), window: '08-11' };
    const buy = async (delivery) => (await world.buy(customer, [[product, 1]], { delivery })).data;
    await buy(tomorrow);
    await world.advance(await buy(tomorrow), 'processing');
    await world.advance(await buy(tomorrow), 'cancelled');
    await buy(time);

    const entries = await entriesOf(await world.as('employee'));

    expect(entries.map(({ day, window, withoutRun }) => [day, window, withoutRun])).toEqual([
      [time.day, time.window, 1],
      [tomorrow.day, tomorrow.window, 2],
    ]);
    expect(entries[1].byStatus).toMatchObject({ pending: 1, processing: 1, cancelled: 1 });
  });

  it('puts a payout late in the evening on the right shop day', async () => {
    const { driver, run } = await busyShop();
    await finish(driver, run);
    world.time.now = new Date('2026-05-01T13:59:59.999Z');
    await payAll();
    const admin = await world.as('admin');
    const daysOf = async (query) => ofKind(await entriesOf(admin, query), 'payout').map(({ day }) => day);

    expect(await daysOf('from=2026-05-01&to=2026-05-01')).toEqual(['2026-05-01']);
    expect(await daysOf('from=2026-05-02&to=2026-05-03')).toEqual([]);

    await world.store.payouts.update({}, { $set: { at: new Date('2026-05-01T14:00:00Z') } });
    expect(await daysOf('from=2026-05-01&to=2026-05-01')).toEqual([]);
    expect(await daysOf('from=2026-05-02&to=2026-05-03')).toEqual(['2026-05-02']);
  });

  it('includes the first and the last day, and nothing around them', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({}, farmer);
    for (const day of ['2026-05-09', '2026-05-10', '2026-05-12', '2026-05-13'])
      await bring(farmer, product, day);
    const entries = await entriesOf(farmer, 'from=2026-05-10&to=2026-05-12');
    expect(entries.map(({ day }) => day)).toEqual(['2026-05-10', '2026-05-12']);
  });

  it.each([
    ['', '2026-05-01', '2026-05-31'],
    ['from=2028-02-10', '2028-02-10', '2028-02-29'],
    ['to=2026-02-10', '2026-02-01', '2026-02-10'],
    ['from=2026-04-27&to=2026-06-07', '2026-04-27', '2026-06-07'],
  ])('reads "%s" as %s to %s', async (query, from, to) => {
    expect(await read(await world.as('employee'), query)).toEqual({ from, to, entries: [] });
  });

  it('starts the month in Brisbane, where it is already the first', async () => {
    world.time.now = new Date('2026-05-31T14:00:00Z');
    expect(await read(await world.as('customer'))).toMatchObject({ from: '2026-06-01', to: '2026-06-30' });
  });

  it.each([
    ['43 days', 'from=2026-04-27&to=2026-06-08', 'to'],
    ['the end before the start', 'from=2026-05-02&to=2026-05-01', 'to'],
    ['a day that does not exist', 'from=2026-02-30', 'from'],
    ['a wrong end', 'to=tomorrow', 'to'],
    ['a wrong warehouse', 'warehouseId=home', 'warehouseId'],
  ])('refuses %s', async (_name, query, field) => {
    const { status, error } = await (await world.as('driver')).get(`/calendar?${query}`);
    expect([status, Object.keys(error.fields)]).toEqual([400, [field]]);
  });
});
