import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, vehicleInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();

describe('R5 vehicles', () => {
  it('can be added, changed and removed by staff', async () => {
    const employee = await world.as('employee');
    const input = vehicleInput({ plate: '582 van', warehouseId: world.home.id });
    const { status, data } = await employee.post('/staff/vehicles', input);
    expect([status, data.plate, data.status]).toEqual([201, '582 VAN', 'free']);

    const path = `/staff/vehicles/${data.id}`;
    expect((await employee.patch(path, { status: 'off-road' })).data.status).toBe('off-road');
    expect((await employee.delete(path)).status).toBe(204);
    expect((await employee.delete(path)).status).toBe(404);
  });

  it('have a plate of their own', async () => {
    const employee = await world.as('employee');
    const first = await world.addVehicle();
    const second = await world.addVehicle();
    const same = vehicleInput({ plate: first.plate, warehouseId: world.home.id });
    expect((await employee.post('/staff/vehicles', same)).status).toBe(409);
    expect((await employee.patch(`/staff/vehicles/${second.id}`, { plate: first.plate })).status).toBe(409);
  });

  it('cannot disappear or move to another city while they are on a run', async () => {
    const product = await world.sell();
    const { data: order } = await world.buy(await world.as('customer'), [[product, 1]]);
    await world.advance(order, 'processing');
    const vehicle = await world.addVehicle();
    const planned = await world.planRun([order], { vehicle });
    const employee = await world.as('employee');
    const path = `/staff/vehicles/${vehicle.id}`;
    const { id: warehouseId } = await world.warehouse({
      name: 'Gold Coast',
      town: 'Molendinar',
      postalCode: '4214',
    });
    expect((await employee.delete(path)).status).toBe(409);
    expect((await employee.patch(path, { warehouseId })).status).toBe(409);
    await planned.driver.post(`/driver/runs/${planned.run.id}/start`);

    expect((await employee.delete(path)).status).toBe(409);
    expect((await employee.patch(path, { status: 'free' })).status).toBe(409);
    expect((await employee.patch(path, { model: 'Carry' })).data).toMatchObject({
      model: 'Carry',
      status: 'on-delivery',
    });
  });

  it.each([
    ['a hand-made on-delivery', { status: 'on-delivery' }, 400],
    ['an unknown type', { type: 'boat' }, 400],
    ['no change at all', {}, 400],
    ['an unknown vehicle', { model: 'Carry' }, 404],
  ])('refuse %s', async (_name, changes, expected) => {
    const employee = await world.as('employee');
    expect((await employee.patch(`/staff/vehicles/${UNKNOWN_ID}`, changes)).status).toBe(expected);
  });
});
