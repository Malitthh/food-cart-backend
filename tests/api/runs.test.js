import { describe, expect, it } from 'vitest';
import { addressInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();

async function accepted(quantity = 1, address = addressInput()) {
  const product = await world.sell({ stock: 100 });
  const customer = await world.as('customer');
  const { data: order } = await world.buy(customer, [[product, quantity]], { address });
  await world.advance(order, 'processing');
  return { customer, order };
}

describe('R5 a run', () => {
  it('starts at the warehouse and visits every home once', async () => {
    const first = await accepted();
    const second = await accepted(1, addressInput({ line1: '5 Other Street' }));
    const { status, run } = await world.planRun([first.order, second.order]);
    expect([status, run.stops.map(({ kind }) => kind)]).toEqual([201, ['warehouse', 'home', 'home']]);
    expect(run.stops.slice(1).map(({ cashCents }) => cashCents)).toEqual(
      [first, second].map(({ order }) => order.totalCents),
    );
  });

  it('takes an order only once, also when two people plan at the same moment', async () => {
    const { order } = await accepted();
    const answers = await Promise.all([world.planRun([order]), world.planRun([order])]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  });

  it('gives a driver and a vehicle one run for each delivery time', async () => {
    const first = await accepted();
    const second = await accepted();
    const { driver } = await world.planRun([first.order]);
    expect((await world.planRun([second.order], { driver })).status).toBe(409);
  });

  it('cannot deliver before the van is loaded', async () => {
    const { order } = await accepted();
    const { driver, run } = await world.planRun([order]);
    await driver.post(`/driver/runs/${run.id}/start`);
    expect((await driver.post(`/driver/runs/${run.id}/stops`, { stop: 1 })).status).toBe(409);
  });

  it('can be taken back before it starts, and not after', async () => {
    const { order } = await accepted();
    const employee = await world.as('employee');
    const first = await world.planRun([order]);
    expect((await employee.delete(`/staff/runs/${first.run.id}`)).status).toBe(204);

    const second = await world.planRun([order]);
    expect(second.status).toBe(201);
    await second.driver.post(`/driver/runs/${second.run.id}/start`);
    expect((await employee.delete(`/staff/runs/${second.run.id}`)).status).toBe(409);
  });

  it('refuses a van that is off the road or in another city', async () => {
    const { order } = await accepted(50);
    const coast = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    const employee = await world.as('employee');
    const broken = await world.addVehicle();
    await employee.patch(`/staff/vehicles/${broken.id}`, { status: 'off-road' });
    const away = await world.addVehicle({ warehouseId: coast.id });
    const answers = [
      await world.planRun([order], { vehicle: broken }),
      await world.planRun([order], { vehicle: away }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([409, 409]);
    expect((await employee.get('/staff/drivers')).data).toHaveLength(2);
  });

  it('counts a stop once when the driver taps twice', async () => {
    const { order } = await accepted();
    const { driver, run } = await world.planRun([order]);
    await driver.post(`/driver/runs/${run.id}/start`);
    const tap = () => driver.post(`/driver/runs/${run.id}/stops`, { stop: 0 });
    expect((await Promise.all([tap(), tap()])).map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await tap()).status).toBe(409);
  });
});

describe('R3 a run belongs to its driver', () => {
  it('looks to another driver as if it does not exist', async () => {
    const { order } = await accepted();
    const { run } = await world.planRun([order]);
    const other = await world.as('driver');
    const path = `/driver/runs/${run.id}`;
    const answers = [
      await other.get(path),
      await other.post(`${path}/start`),
      await other.post(`${path}/stops`, { stop: 0 }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect((await other.get('/driver/runs')).data).toEqual([]);
  });

  it('tells a customer how many stops are before, and never where', async () => {
    const first = await accepted(1, addressInput({ name: 'Harry Cole', line1: '5 Other Street' }));
    const second = await accepted();
    const planned = await world.planRun([first.order, second.order]);
    await planned.driver.post(`/driver/runs/${planned.run.id}/start`);
    await world.finishStops(planned, 'warehouse');

    const seen = await Promise.all(
      [first, second].map(({ customer, order }) => customer.get(`/orders/${order.id}`)),
    );
    expect(seen.map(({ data }) => data.trip.stopsBefore).sort()).toEqual([0, 1]);
    expect(JSON.stringify(seen[1].data)).not.toMatch(/Harry Cole|Other Street/);
  });
});
