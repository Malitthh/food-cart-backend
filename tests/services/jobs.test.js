import { describe, expect, it } from 'vitest';
import { jobView } from '../../src/http/application-views.js';
import { addressInput } from '../support/data.js';
import { COAST, PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const jobs = () => shop.services.jobs;
const PIN = { lat: -27.4667, lng: 153.0449 };
const walker = () => shop.as('driver', { ride: 'foot' });
/** With a van of the own, as an approval makes it. */
async function vanDriver(changes) {
  const driver = await shop.as('driver', changes);
  const own = { driverId: driver._id, warehouseId: null, type: 'van', make: 'Suzuki', model: 'Every' };
  await shop.store.vehicles.insert({ ...own, plate: `T-${idOf(driver).slice(-8)}`, status: 'free' });
  return driver;
}
const newsOf = async (user) => (await shop.services.notices.list(user)).rows.map(({ kind }) => kind);
const listOf = async (driver) => (await jobs().list(driver)).map(idOf);

/** An order that the store has accepted. Nobody brings it yet. */
async function accepted({ quantity = 1, customer, ...more } = {}) {
  const product = await shop.sell({ stock: 100 });
  const buyer = customer ?? (await shop.as('customer'));
  const order = await shop.buy(buyer, [[product, quantity]], more);
  await shop.advance(order, 'processing');
  return { order, customer: buyer };
}

describe('R19 an order on its way through the platform', () => {
  it('tells everybody who has to do something next, and nobody else', async () => {
    const [owner, driver, far] = [
      await shop.as('store'),
      await walker(),
      await shop.as('driver', {
        ride: 'foot',
        base: { town: 'Nerang', postalCode: '4211', lat: -28, lng: 153.3 },
      }),
    ];
    const other = await shop.as('store', { warehouseId: (await shop.warehouse(COAST))._id });
    const customer = await shop.as('customer');
    const order = await shop.buy(customer, [[await shop.sell(), 1]]);
    expect(await newsOf(owner)).toEqual(['order-new']);

    await shop.services.orders.changeStatus(owner, idOf(order), { status: 'processing' });
    expect([await newsOf(driver), await newsOf(customer)]).toEqual([['job-open'], ['order-accepted']]);

    shop.time.now = new Date(shop.time.now.getTime() + 60_000);
    const run = await jobs().take(driver, idOf(order));
    expect((await newsOf(owner))[0]).toBe('order-taken');
    expect((await newsOf(customer))[0]).toBe('order-taken');

    const { runs } = shop.services;
    await runs.start(driver, idOf(run));
    for (const stop of run.stops.keys()) {
      shop.time.now = new Date(shop.time.now.getTime() + 60_000);
      await runs.finishStop(driver, idOf(run), { stop });
    }
    expect((await newsOf(customer)).slice(0, 2)).toEqual(['order-delivered', 'order-shipped']);
    expect((await shop.orderNow(order)).status).toBe('delivered');
    expect([await newsOf(far), await newsOf(other)]).toEqual([[], []]);
  });

  it('is open again at once when the driver gives it back', async () => {
    const [owner, first, second] = [await shop.as('store'), await walker(), await walker()];
    const { order } = await accepted();
    const run = await jobs().take(first, idOf(order));
    expect(await listOf(second)).toEqual([]);
    await jobs().giveBack(first, idOf(run));
    expect([await listOf(first), await listOf(second)]).toEqual([[idOf(order)], [idOf(order)]]);
    expect(await newsOf(owner)).toContain('job-given-back');
    expect((await newsOf(second)).filter((kind) => kind === 'job-open')).toHaveLength(2);
    expect((await newsOf(first)).filter((kind) => kind === 'job-open')).toHaveLength(1);
  });

  it('cannot be given back once it is on the road, or by somebody else', async () => {
    const [driver, other] = [await walker(), await walker()];
    const run = await jobs().take(driver, idOf((await accepted()).order));
    expect(await refusal(jobs().giveBack(other, idOf(run)))).toEqual(['NOT_FOUND']);
    await shop.services.runs.start(driver, idOf(run));
    expect(await refusal(jobs().giveBack(driver, idOf(run)))).toEqual(['CONFLICT']);
  });
});

describe('R19 a job', () => {
  it('goes to the first one who says yes', async () => {
    const [first, second] = [await walker(), await walker()];
    const { order } = await accepted();
    const take = (driver) => jobs().take(driver, idOf(order));
    expect(await together(take(first), take(second))).toEqual(['CONFLICT', 'ok']);
    expect(await shop.store.runs.count()).toBe(1);
  });

  it('is there only for an accepted order, whose goods have arrived', async () => {
    const driver = await walker();
    const waiting = await shop.buy(await shop.as('customer'), [[await shop.sell(), 1]]);
    expect(await listOf(driver)).toEqual([]);
    expect(await refusal(jobs().take(driver, idOf(waiting)))).toEqual(['CONFLICT']);
    const { order } = await accepted();
    await shop.store.orders.update({ _id: order._id }, { $set: { arrived: false } });
    expect(await listOf(driver)).toEqual([]);
    expect(await refusal(jobs().take(driver, idOf(order)))).toEqual(['CONFLICT']);
  });

  it('cannot be found by somebody who cannot bring it', async () => {
    const [onFoot, byVan] = [await walker(), await vanDriver()];
    const { order: heavy } = await accepted({ quantity: 13 });
    const address = addressInput({ city: 'Chermside', postalCode: '4032' });
    const { order: distant } = await accepted({ address });
    expect(await listOf(onFoot)).toEqual([]);
    for (const order of [heavy, distant]) {
      expect(await refusal(jobs().take(onFoot, idOf(order)))).toEqual(['NOT_FOUND']);
    }
    expect((await listOf(byVan)).sort()).toEqual([heavy, distant].map(idOf).sort());
  });

  it('is over when its delivery time has begun', async () => {
    const driver = await walker();
    const { order } = await accepted();
    shop.time.now = new Date('2026-05-01T20:00:00+10:00');
    expect(await listOf(driver)).toEqual([]);
    expect(await refusal(jobs().take(driver, idOf(order)))).toEqual(['CONFLICT']);
  });

  it('shows how far and how much, and no name, door or phone', async () => {
    const driver = await walker();
    await accepted({ quantity: 3 });
    const [job] = (await jobs().list(driver)).map(jobView);
    expect(job).toMatchObject({ suburb: 'New Farm', packs: 3, store: { name: 'Brisbane' } });
    expect(JSON.stringify(job)).not.toMatch(/Emma Clarke|Example|0491|lat|lng/);
  });

  it('is sorted by the whole way, the shortest first', async () => {
    const driver = await vanDriver();
    const { order: far } = await accepted({
      address: addressInput({ city: 'Chermside', postalCode: '4032' }),
    });
    const { order: near } = await accepted();
    expect(await listOf(driver)).toEqual([near, far].map(idOf));
  });
});

describe('R19 two jobs at one time', () => {
  it('fit on one way until it starts, as far as one person can carry', async () => {
    const driver = await walker();
    const [first, second, third] = [
      (await accepted({ quantity: 6 })).order,
      (await accepted({ quantity: 6, address: addressInput({ line1: '5 Other Street', pin: PIN }) })).order,
      (await accepted({ quantity: 1 })).order,
    ];
    await jobs().take(driver, idOf(first));
    expect((await listOf(driver)).sort()).toEqual([second, third].map(idOf).sort());
    const run = await jobs().take(driver, idOf(second));
    expect(run.stops.map(({ kind }) => kind)).toEqual(['warehouse', 'home', 'home']);
    // Twelve packs are all that one person can carry.
    expect(await listOf(driver)).toEqual([]);
    expect(await refusal(jobs().take(driver, idOf(third)))).toEqual(['CONFLICT']);
    expect(await shop.store.runs.count()).toBe(1);
  });

  it('never put somebody without a driver licence into a van of the store', async () => {
    const driver = await walker();
    const { order } = await accepted();
    expect(await refusal(shop.planRun([order], { driver }))).toEqual(['CONFLICT']);
    const { run } = await shop.planRun([order], { driver, vehicle: driver });
    expect(run.vehicle).toMatchObject({ plate: '', type: 'foot' });
  });

  it('never make two ways at once, also in overlapping calls', async () => {
    const driver = await walker();
    const orders = [(await accepted({ quantity: 7 })).order, (await accepted({ quantity: 7 })).order];
    const works = orders.map((order) => jobs().take(driver, idOf(order)));
    expect(await together(...works)).toEqual(['CONFLICT', 'ok']);
    expect((await shop.services.runs.list(driver, PAGE)).total).toBe(1);
  });

  it('are not for somebody who has left, or whose van is off the road', async () => {
    const driver = await vanDriver();
    const run = await jobs().take(driver, idOf((await accepted()).order));
    await shop.services.runs.start(driver, idOf(run));
    const { order } = await accepted();
    expect(await listOf(driver)).toEqual([]);
    expect(await refusal(jobs().take(driver, idOf(order)))).toEqual(['CONFLICT']);
    const other = await vanDriver();
    await shop.store.vehicles.update({ driverId: other._id }, { $set: { status: 'off-road' } });
    expect(await refusal(jobs().take(other, idOf(order)))).toEqual(['CONFLICT']);
  });
});

describe('R19 jobs by their time', () => {
  const openTimes = async () => {
    const where = { warehouse: { id: idOf(shop.home) }, km: 0, transferKm: null };
    const days = await shop.services.delivery.list(where);
    return days.flatMap(({ day, windows }) =>
      windows.filter(({ open }) => open).map(({ window }) => ({ day, window })),
    );
  };
  const nextDay = (times) => times.find(({ day }) => day !== times[0].day);

  it('put what is due today on top, also when another day has a shorter way', async () => {
    const driver = await vanDriver();
    const times = await openTimes();
    const near = await accepted({ delivery: nextDay(times) });
    const address = addressInput({ city: 'Chermside', postalCode: '4032' });
    const today = await accepted({ address, delivery: times[0] });
    expect(await listOf(driver)).toEqual([today.order, near.order].map(idOf));
  });

  it('of equal ways put the one that is due first on top, whoever ordered earlier', async () => {
    const driver = await walker();
    const later = (await openTimes()).filter(({ day }, _, [first]) => day !== first.day);
    const [near, far] = later;
    const late = await accepted({ delivery: far });
    const soon = await accepted({ delivery: near });
    expect(await listOf(driver)).toEqual([soon.order, late.order].map(idOf));
  });
});

describe('R19 news', () => {
  it('are only the own ones, and only what was on the screen is read', async () => {
    const [customer, other] = [await shop.as('customer'), await shop.as('customer')];
    await accepted({ customer });
    const { notices } = shop.services;
    const { rows } = await notices.list(customer);
    await notices.read(other, rows.map(idOf));
    expect((await notices.list(customer)).unread).toBe(1);
    shop.time.now = new Date(shop.time.now.getTime() + 60_000);
    await accepted({ customer });
    await notices.read(customer, rows.map(idOf));
    const now = await notices.list(customer);
    expect([now.unread, now.rows.map(({ readAt }) => readAt === null)]).toEqual([1, [true, false]]);
  });

  it('can be taken away one by one or all at once, by their owner only, and something newer stays', async () => {
    const [customer, other] = [await shop.as('customer'), await shop.as('customer')];
    const { notices } = shop.services;
    const later = () => (shop.time.now = new Date(shop.time.now.getTime() + 60_000));
    for (let order = 0; order < 4; order++) {
      later();
      await accepted({ customer });
    }
    const [newest, second, third, oldest] = (await notices.list(customer)).rows.map(idOf);
    const left = async () => (await notices.list(customer)).rows.map(idOf);
    await notices.clear(other, [newest, second, third, oldest], true);
    expect(await left()).toEqual([newest, second, third, oldest]);
    await notices.clear(customer, [third], false);
    expect(await left()).toEqual([newest, second, oldest]);
    await notices.clear(customer, [third], true);
    expect(await left()).toEqual([newest, second, oldest]);
    await notices.clear(customer, [second], true);
    expect(await left()).toEqual([newest]);
  });
});

describe('R19 what an admin sees first', () => {
  const read = async () => shop.services.overview.read();

  it('is an order that no store answers, after 30 minutes', async () => {
    const order = await shop.buy(await shop.as('customer'), [[await shop.sell(), 1]]);
    shop.time.now = new Date(shop.time.now.getTime() + 30 * 60_000);
    expect((await read()).tasks.orders).toBe(0);
    shop.time.now = new Date(shop.time.now.getTime() + 1000);
    const { tasks, troubles } = await read();
    expect([tasks.orders, troubles.map(({ order: { number }, trouble }) => [number, trouble])]).toEqual([
      1,
      [[order.number, 'not-accepted']],
    ]);
  });

  it('is how many people work here, and how many wait', async () => {
    await shop.as('driver');
    await shop.as('driver', { approved: false });
    await shop.as('customer', { active: false });
    const { people } = await read();
    const row = (role) => people.find((one) => one.role === role);
    expect(row('driver')).toEqual({ role: 'driver', approved: 1, waiting: 1, toRead: 0 });
    expect(row('customer')).toEqual({ role: 'customer', approved: 0, waiting: 0, toRead: 0 });
  });
});
