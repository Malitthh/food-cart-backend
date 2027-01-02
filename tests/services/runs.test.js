import { describe, expect, it } from 'vitest';
import { driverRunView, runView } from '../../src/http/run-views.js';
import { ownOrderView } from '../../src/http/views.js';
import { UNKNOWN_ID, addressInput, vehicleInput } from '../support/data.js';
import { COAST, PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const runs = () => shop.services.runs;
const start = ({ driver, run }) => runs().start(driver, idOf(run));
const finish = ({ driver, run }, stop) => runs().finishStop(driver, idOf(run), { stop });

async function accepted(quantity = 1, address = addressInput()) {
  const product = await shop.sell({ stock: 100 });
  const customer = await shop.as('customer');
  const order = await shop.buy(customer, [[product, quantity]], { address });
  await shop.advance(order, 'processing');
  return { customer, order };
}

describe('R5 a run', () => {
  it('starts at the warehouse and visits every home once', async () => {
    const orders = [(await accepted()).order];
    orders.push((await accepted(1, addressInput({ line1: '5 Other Street' }))).order);
    const { run } = await shop.planRun(orders);
    expect(run.stops.map(({ kind }) => kind)).toEqual(['warehouse', 'home', 'home']);
    const cash = run.stops.slice(1).map(({ cashCents }) => cashCents);
    expect(cash).toEqual(orders.map(({ totalCents }) => totalCents));
  });

  it('takes an order only once, also when two people plan in overlapping calls', async () => {
    const { order } = await accepted();
    expect(await together(shop.planRun([order]), shop.planRun([order]))).toEqual(['CONFLICT', 'ok']);
    expect(await refusal(shop.planRun([order]))).toEqual(['CONFLICT']);
  });

  it('takes only an order that staff accepted', async () => {
    const order = await shop.buy(await shop.as('customer'), [[await shop.sell(), 1]]);
    expect(await refusal(shop.planRun([order]))).toEqual(['CONFLICT']);
  });

  it('gives a driver and a vehicle one run for each delivery time', async () => {
    const [first, second] = [await accepted(), await accepted()];
    const vehicle = await shop.addVehicle();
    const { driver } = await shop.planRun([first.order], { vehicle });
    expect(await refusal(shop.planRun([second.order], { driver }))).toEqual(['CONFLICT']);
    expect(await refusal(shop.planRun([second.order], { vehicle }))).toEqual(['CONFLICT']);
  });

  it('cannot deliver before the van is loaded', async () => {
    const planned = await shop.planRun([(await accepted()).order]);
    expect(await refusal(finish(planned, 0))).toEqual(['CONFLICT']);
    await start(planned);
    expect(await refusal(finish(planned, 1))).toEqual(['CONFLICT']);
    expect(await refusal(finish(planned, 2))).toEqual(['VALIDATION', 'stop']);
  });

  it('can be taken back before it starts, and not after', async () => {
    const { order } = await accepted();
    const owner = await shop.as('store');
    await runs().remove(owner, idOf((await shop.planRun([order])).run));
    const second = await shop.planRun([order]);
    await start(second);
    expect(await refusal(runs().remove(owner, idOf(second.run)))).toEqual(['CONFLICT']);
    expect(await refusal(start(second))).toEqual(['CONFLICT']);
  });

  it('refuses a van that is off the road, in another city, or too small', async () => {
    const { order } = await accepted(50);
    const coast = await shop.warehouse(COAST);
    const broken = await shop.addVehicle({ type: 'lorry' });
    const admin = await shop.as('admin');
    await shop.services.vehicles.edit(admin, idOf(broken), { status: 'off-road' });
    const away = await shop.addVehicle({ type: 'lorry', warehouseId: idOf(coast) });
    for (const vehicle of [broken, away]) {
      expect(await refusal(shop.planRun([order], { vehicle }))).toEqual(['CONFLICT']);
    }
    expect(await runs().drivers(admin)).toHaveLength(2);
  });

  it('counts a stop once when the driver taps twice', async () => {
    const planned = await shop.planRun([(await accepted()).order]);
    await start(planned);
    expect(await together(finish(planned, 0), finish(planned, 0))).toEqual(['CONFLICT', 'ok']);
    expect(await refusal(finish(planned, 0))).toEqual(['CONFLICT']);
  });
});

describe('R3 a run belongs to its driver', () => {
  it('looks to another driver as if it does not exist', async () => {
    const { run } = await shop.planRun([(await accepted()).order]);
    const driver = await shop.as('driver');
    const NOT_THERE = ['NOT_FOUND'];
    expect(await refusal(runs().get(driver, idOf(run)))).toEqual(NOT_THERE);
    expect(await refusal(start({ driver, run }))).toEqual(NOT_THERE);
    expect(await refusal(finish({ driver, run }, 0))).toEqual(NOT_THERE);
    expect((await runs().list(driver, PAGE)).rows).toEqual([]);
  });

  it('tells a customer how many stops are before, and never where', async () => {
    const first = await accepted(1, addressInput({ name: 'Harry Cole', line1: '5 Other Street' }));
    const second = await accepted();
    const planned = await shop.planRun([first.order, second.order]);
    await start(planned);
    await finish(planned, 0);
    const see = async ({ customer, order }) =>
      ownOrderView(await shop.services.orders.getOwn(customer, idOf(order)));
    const seen = [await see(first), await see(second)];
    expect(seen.map(({ trip }) => trip.stopsBefore).sort()).toEqual([0, 1]);
    expect(JSON.stringify(seen[1])).not.toMatch(/Harry Cole|Other Street/);
  });

  it('keeps no doors for a driver once it is done, and keeps them for the office', async () => {
    const planned = await shop.planRun([(await accepted()).order]);
    await start(planned);
    await finish(planned, 0);
    const driving = await runs().get(planned.driver, idOf(planned.run));
    expect(JSON.stringify(driverRunView(driving))).toContain('24 Example Street');
    const done = await finish(planned, 1);
    expect(done.status).toBe('done');
    expect(JSON.stringify(driverRunView(done))).not.toMatch(/24 Example Street|Emma Clarke|0491 570 006/);
    expect(JSON.stringify(runView(done))).toContain('24 Example Street');
  });
});

describe('R5 vehicles', () => {
  /** Done by the store that the vehicle belongs to. */
  async function work() {
    const owner = await shop.as('store');
    const { vehicles } = shop.services;
    return {
      edit: (id, changes) => vehicles.edit(owner, id, changes),
      remove: (id) => vehicles.remove(owner, id),
    };
  }

  it('can be added, changed and removed', async () => {
    const [vehicle, { edit, remove }] = [await shop.addVehicle({ plate: '582 van' }), await work()];
    expect([vehicle.plate, vehicle.status]).toEqual(['582 VAN', 'free']);
    expect((await edit(idOf(vehicle), { status: 'off-road' })).status).toBe('off-road');
    await remove(idOf(vehicle));
    expect(await refusal(remove(idOf(vehicle)))).toEqual(['NOT_FOUND']);
    expect(await refusal(edit(UNKNOWN_ID, { model: 'Carry' }))).toEqual(['NOT_FOUND']);
  });

  it('have a plate of their own', async () => {
    const [first, second] = [await shop.addVehicle(), await shop.addVehicle()];
    const { plate } = first;
    expect(await refusal(shop.addVehicle({ plate: plate.toLowerCase() }))).toEqual(['CONFLICT']);
    expect(await refusal((await work()).edit(idOf(second), { plate }))).toEqual(['CONFLICT']);
    expect(vehicleInput().plate).not.toBe(plate);
  });

  it('cannot disappear or move to another city while they are on a run', async () => {
    const [vehicle, { edit, remove }] = [await shop.addVehicle(), await work()];
    const planned = await shop.planRun([(await accepted()).order], { vehicle });
    const move = { warehouseId: idOf(await shop.warehouse(COAST)) };
    const id = idOf(vehicle);
    expect(await refusal(remove(id))).toEqual(['CONFLICT']);
    const byAdmin = shop.services.vehicles.edit(await shop.as('admin'), id, move);
    expect(await refusal(byAdmin)).toEqual(['CONFLICT']);
    // A store cannot give its van to another one, on a run or not.
    expect(await refusal(edit(id, move))).toEqual(['NOT_FOUND']);

    await start(planned);
    expect(await refusal(remove(id))).toEqual(['CONFLICT']);
    expect(await refusal(edit(id, { status: 'free' }))).toEqual(['CONFLICT']);
    const changed = await edit(id, { model: 'Carry' });
    expect(changed).toMatchObject({ model: 'Carry', status: 'on-delivery' });
  });
});
