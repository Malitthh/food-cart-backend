import { conflict, notFound } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';

const NOT_ON_DELIVERY = Object.freeze({ status: { $ne: 'on-delivery' } });

export function createVehicleService({ store, warehouses }) {
  const withWarehouse = async (vehicle) => ({
    ...vehicle,
    warehouse: await warehouses.get(vehicle.warehouseId),
  });

  async function refusePlanned(id) {
    if (await store.runs.findOne({ 'vehicle.id': id, status: 'planned' })) {
      throw conflict('This vehicle has a planned run. Delete the run first.');
    }
  }

  async function refuseSamePlate(work) {
    try {
      return await work();
    } catch (error) {
      if (isDuplicate(error)) throw conflict('There is already a vehicle with this plate.');
      throw error;
    }
  }

  async function explainMiss(id) {
    if (!(await store.vehicles.findOne({ _id: id }))) throw notFound('The vehicle');
    throw conflict('This vehicle is on a delivery.');
  }

  return {
    async list({ status, warehouseId, ...paging }) {
      const filter = { ...(status && { status }), ...(warehouseId && { warehouseId }) };
      const found = await findPage(store.vehicles, filter, { ...paging, sort: { plate: 1 } });
      return { ...found, rows: await Promise.all(found.rows.map(withWarehouse)) };
    },

    async create(input) {
      await warehouses.get(input.warehouseId);
      return withWarehouse(await refuseSamePlate(() => store.vehicles.insert({ ...input, status: 'free' })));
    },

    async edit(id, changes) {
      if (changes.warehouseId) await warehouses.get(changes.warehouseId);
      // A run was planned for the room of this vehicle and for the building where it stands.
      const breaksPlans = changes.warehouseId || changes.type;
      if (breaksPlans) await refusePlanned(id);
      const mustRest = changes.status || breaksPlans;
      const filter = { _id: id, ...(mustRest && NOT_ON_DELIVERY) };
      const vehicle = await refuseSamePlate(() => store.vehicles.update(filter, { $set: changes }));
      return vehicle ? withWarehouse(vehicle) : explainMiss(id);
    },

    async remove(id) {
      await refusePlanned(id);
      if (!(await store.vehicles.remove({ _id: id, ...NOT_ON_DELIVERY }))) await explainMiss(id);
    },
  };
}
