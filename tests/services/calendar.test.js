import { describe, expect, it } from 'vitest';
import { calendarView } from '../../src/http/calendar-views.js';
import { calendarQuery } from '../../src/schemas/input.js';
import { UNKNOWN_ID, addressInput } from '../support/data.js';
import { COAST, idOf, refusal, useShop } from '../support/shop.js';

// Friday 1 May 2026, 9:30 in the morning.
const TODAY = '2026-05-01';
const shop = useShop();
const read = async (person, query = {}) =>
  calendarView(await shop.services.calendar.read(person, calendarQuery.parse(query)));
const entriesOf = async (person, query) => (await read(person, query)).entries;
const idsOf = async (person, query) => (await entriesOf(person, query)).map(({ id }) => id).sort();
const ids = (...rows) => rows.map(idOf).sort();
const ofKind = (entries, kind) => entries.filter((entry) => entry.kind === kind);

const bring = (farmer, product, day, warehouse = shop.home) => {
  const items = shop.linesOf([[product, 5]]);
  return shop.services.transfers.announce(farmer, { warehouseId: idOf(warehouse), day, items });
};

/** Two farms, two buyers, two drivers: enough to see something that is not yours. */
async function busyShop() {
  const [farmer, otherFarmer] = [await shop.farmer({ name: 'Own Farm' }), await shop.farmer()];
  const product = await shop.sell({}, farmer);
  const otherProduct = await shop.sell({ name: 'Red Apple' }, otherFarmer);
  const [customer, restaurant] = [await shop.as('customer'), await shop.restaurant()];
  const order = await shop.buy(customer, [[product, 1]]);
  const otherOrder = await shop.buy(restaurant, [[otherProduct, 1]]);
  await shop.advance(order, 'processing');
  await shop.advance(otherOrder, 'processing');
  const [planned, otherPlanned] = [await shop.planRun([order]), await shop.planRun([otherOrder])];
  const transfer = await bring(farmer, product, '2026-05-04');
  const otherTransfer = await bring(otherFarmer, otherProduct, '2026-05-05');
  return {
    ...{ farmer, otherFarmer, product, otherProduct, customer, restaurant, order, otherOrder },
    ...{ planned, otherPlanned, transfer, otherTransfer },
  };
}

/** The driver brings everything, and an admin pays the farm. */
async function bringAndPay({ driver, run }) {
  await shop.services.runs.start(driver, idOf(run));
  for (const stop of run.stops.keys()) await shop.services.runs.finishStop(driver, idOf(run), { stop });
  const { payouts } = shop.services;
  const [{ payee, payCents }] = (await payouts.list()).filter(({ payee: { kind } }) => kind === 'farm');
  return payouts.record(await shop.as('admin'), payee.id, { kind: 'farm', expectedCents: payCents });
}

describe('R3 the calendar shows only what is yours', () => {
  it('gives a driver the own runs', async () => {
    const { planned, otherPlanned, order } = await busyShop();
    const { driver, run } = planned;
    expect(await entriesOf(driver)).toEqual([
      {
        ...{ kind: 'run', ...order.delivery, id: idOf(run), number: run.number, status: 'planned' },
        warehouse: { id: idOf(shop.home), name: 'Brisbane', town: 'New Farm' },
        driver: { id: idOf(driver), name: driver.name },
        ...{ plate: run.vehicle.plate, homes: 1, km: run.km },
      },
    ]);
    expect(await idsOf(otherPlanned.driver)).toEqual(ids(otherPlanned.run));
    expect(await entriesOf(await shop.as('driver'))).toEqual([]);
  });

  it('gives a customer and a restaurant the own orders', async () => {
    const { customer, order, restaurant, otherOrder } = await busyShop();
    const { delivery, number, totalCents } = order;
    expect(await entriesOf(customer)).toEqual([
      { kind: 'order', ...delivery, id: idOf(order), number, status: 'processing', totalCents },
    ]);
    expect(await idsOf(restaurant)).toEqual(ids(otherOrder));
    expect(await entriesOf(await shop.as('customer'))).toEqual([]);
  });

  it('gives a farmer the own goods on their way, and the own payouts', async () => {
    const { farmer, otherFarmer, planned, transfer, otherTransfer } = await busyShop();
    const payout = await bringAndPay(planned);
    const entries = await entriesOf(farmer);
    expect(entries.map(({ kind, id }) => [kind, id])).toEqual([
      ['payout', idOf(payout)],
      ['transfer', idOf(transfer)],
    ]);
    expect(entries[0]).toMatchObject({ day: TODAY, window: null, cents: payout.cents });
    expect(entries[1]).toMatchObject({ day: '2026-05-04', status: 'on-the-way', products: 1 });
    expect(await idsOf(otherFarmer)).toEqual(ids(otherTransfer));
    expect(await entriesOf(await shop.farmer())).toEqual([]);
  });

  it('opens nothing more for somebody who names a warehouse', async () => {
    const { farmer, otherFarmer, otherProduct, planned, customer, order, transfer } = await busyShop();
    const far = await shop.warehouse(COAST);
    const foreign = await bring(otherFarmer, otherProduct, '2026-05-06', far);
    const here = { warehouseId: idOf(shop.home) };
    const there = { warehouseId: idOf(far) };
    expect(await idsOf(farmer, here)).toEqual(ids(transfer));
    expect(await idsOf(planned.driver, here)).toEqual(ids(planned.run));
    expect(await idsOf(customer, here)).toEqual(ids(order));
    for (const person of [farmer, planned.driver, customer]) expect(await idsOf(person, there)).toEqual([]);
    expect(await idsOf(otherFarmer, there)).toEqual(ids(foreign));
    expect(await idsOf(farmer, { warehouseId: UNKNOWN_ID })).toEqual([]);
  });

  it('gives a store everything but the payouts of others, and an admin those too', async () => {
    const { planned, otherPlanned, transfer, otherTransfer, order } = await busyShop();
    const payout = await bringAndPay(planned);
    const office = [planned.run, otherPlanned.run, transfer, otherTransfer];
    const byStatus = { pending: 0, processing: 1, shipped: 0, delivered: 1, cancelled: 0 };
    for (const [role, more] of [
      ['store', []],
      ['admin', [payout]],
    ]) {
      const entries = await entriesOf(await shop.as(role));
      const counted = ofKind(entries, 'orders');
      expect(counted).toMatchObject([{ ...order.delivery, id: null, byStatus, withoutRun: 0 }]);
      const others = entries.filter(({ kind }) => kind !== 'orders').map(({ id }) => id);
      expect(others.sort()).toEqual(ids(...office, ...more));
    }
  });

  it('keeps warehouses apart for staff', async () => {
    const { product } = await busyShop();
    const [far, admin] = [await shop.warehouse(COAST), await shop.as('admin')];
    expect(await idsOf(admin, { warehouseId: idOf(far) })).toEqual([]);
    const items = shop.linesOf([[product, 1]]);
    const moved = await shop.services.transfers.plan(admin, {
      fromId: idOf(shop.home),
      toId: idOf(far),
      items,
    });
    expect(await idsOf(admin, { warehouseId: idOf(far) })).toEqual(ids(moved));
    const here = await entriesOf(admin, { warehouseId: idOf(shop.home) });
    const kinds = ['transfer', 'run', 'orders'].map((kind) => ofKind(here, kind).length);
    expect(kinds).toEqual([3, 2, 1]);
  });

  it('gives a store its own building, also when it names another one', async () => {
    await busyShop();
    const far = await shop.warehouse(COAST);
    const owner = await shop.as('store', { warehouseId: far._id });
    expect(await idsOf(owner)).toEqual([]);
    expect(await idsOf(owner, { warehouseId: idOf(shop.home) })).toEqual([]);
  });
});

describe('R11 the calendar', () => {
  it('names no customer, door, phone or email to anybody', async () => {
    const { planned, farmer, customer, order } = await busyShop();
    const { line1, phone, name } = addressInput();
    for (const person of [planned.driver, farmer, await shop.as('store'), await shop.as('admin')]) {
      const text = JSON.stringify(await read(person));
      for (const secret of [line1, phone, name, customer.name, customer.email, order.number]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe('R7 the days of the calendar', () => {
  it('counts orders without a run, in the order of their time', async () => {
    const [product, customer] = [await shop.sell(), await shop.as('customer')];
    const tomorrow = { day: '2026-05-02', window: '08-11' };
    const buy = (delivery) => shop.buy(customer, [[product, 1]], { delivery });
    await buy(tomorrow);
    await shop.advance(await buy(tomorrow), 'processing');
    await shop.advance(await buy(tomorrow), 'cancelled');
    await buy({ day: TODAY, window: '14-17' });
    const entries = await entriesOf(await shop.as('store'));
    expect(entries.map(({ day, window, withoutRun }) => [day, window, withoutRun])).toEqual([
      [TODAY, '14-17', 1],
      ['2026-05-02', '08-11', 2],
    ]);
    expect(entries[1].byStatus).toMatchObject({ pending: 1, processing: 1, cancelled: 1 });
  });

  it('put a payout late in the evening on the right shop day', async () => {
    const { planned } = await busyShop();
    await bringAndPay(planned);
    const admin = await shop.as('admin');
    const paidOn = async (moment, from, to) => {
      await shop.store.payouts.update({}, { $set: { at: new Date(moment) } });
      return ofKind(await entriesOf(admin, { from, to }), 'payout').map(({ day }) => day);
    };
    const [evening, midnight] = ['2026-05-01T13:59:59.999Z', '2026-05-01T14:00:00Z'];
    expect(await paidOn(evening, TODAY, TODAY)).toEqual([TODAY]);
    expect(await paidOn(evening, '2026-05-02', '2026-05-03')).toEqual([]);
    expect(await paidOn(midnight, TODAY, TODAY)).toEqual([]);
    expect(await paidOn(midnight, '2026-05-02', '2026-05-03')).toEqual(['2026-05-02']);
  });

  it('include the first and the last one, and nothing around them', async () => {
    const farmer = await shop.farmer();
    const product = await shop.sell({}, farmer);
    for (const day of ['09', '10', '12', '13']) await bring(farmer, product, `2026-05-${day}`);
    const entries = await entriesOf(farmer, { from: '2026-05-10', to: '2026-05-12' });
    expect(entries.map(({ day }) => day)).toEqual(['2026-05-10', '2026-05-12']);
  });

  it.each([
    [{}, '2026-05-01', '2026-05-31'],
    [{ from: '2028-02-10' }, '2028-02-10', '2028-02-29'],
    [{ to: '2026-02-10' }, '2026-02-01', '2026-02-10'],
    [{ from: '2026-04-27', to: '2026-06-07' }, '2026-04-27', '2026-06-07'],
  ])('of %j are %s to %s', async (query, from, to) => {
    expect(await read(await shop.as('store'), query)).toEqual({ from, to, entries: [] });
  });

  it('start a month in Brisbane, where it is already the first', async () => {
    shop.time.now = new Date('2026-05-31T14:00:00Z');
    expect(await read(await shop.as('customer'))).toMatchObject({ from: '2026-06-01', to: '2026-06-30' });
  });

  it.each([
    ['43', { from: '2026-04-27', to: '2026-06-08' }],
    ['in the wrong order', { from: '2026-05-02', to: '2026-05-01' }],
  ])('are never %s', async (_name, query) => {
    expect(await refusal(read(await shop.as('driver'), query))).toEqual(['VALIDATION', 'to']);
  });
});
