import { conflict, notFound } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';
import { buildingFor, refuseForeign } from './reach.js';

const NOT_ON_DELIVERY = Object.freeze({ status: { $ne: 'on-delivery' } });

export function createVehicleService({ store, warehouses }) {
  /** The store or the driver that it belongs to. */
  const withOwner = async (vehicle) => ({
    ...vehicle,
    warehouse: vehicle.warehouseId && (await warehouses.get(vehicle.warehouseId)),
    driver: vehicle.driverId && (await store.users.findOne({ _id: vehicle.driverId })),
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

  /** The vehicle of a driver has no building, so no store can change it. */
  async function getFor(user, id) {
    const vehicle = await store.vehicles.findOne({ _id: id });
    if (!vehicle) throw notFound('The vehicle');
    refuseForeign(user, vehicle.warehouseId, 'The vehicle');
    return vehicle;
  }
  const onTheRoad = () => conflict('This vehicle is on a delivery.');

  return {
    async list(user, { status, warehouseId: asked, ...paging }) {
      const warehouseId = buildingFor(user, asked);
      const filter = { ...(status && { status }), ...(warehouseId && { warehouseId }) };
      const found = await findPage(store.vehicles, filter, { ...paging, sort: { plate: 1 } });
      return { ...found, rows: await Promise.all(found.rows.map(withOwner)) };
    },

    async create(user, input) {
      refuseForeign(user, input.warehouseId, 'The store');
      await warehouses.get(input.warehouseId);
      return withOwner(await refuseSamePlate(() => store.vehicles.insert({ ...input, status: 'free' })));
    },

    async edit(user, id, changes) {
      const known = await getFor(user, id);
      if (changes.warehouseId) {
        if (known.driverId) throw conflict('This vehicle belongs to a driver.');
        refuseForeign(user, changes.warehouseId, 'The store');
        await warehouses.get(changes.warehouseId);
      }
      // A run was planned for the room of this vehicle and for the building where it stands.
      const breaksPlans = changes.warehouseId || changes.type;
      if (breaksPlans) await refusePlanned(id);
      const mustRest = changes.status || breaksPlans;
      const filter = { _id: id, ...(mustRest && NOT_ON_DELIVERY) };
      const vehicle = await refuseSamePlate(() => store.vehicles.update(filter, { $set: changes }));
      if (!vehicle) throw onTheRoad();
      return withOwner(vehicle);
    },

    async remove(user, id) {
      const { driverId } = await getFor(user, id);
      if (driverId) throw conflict('This vehicle belongs to a driver. Switch the account off instead.');
      await refusePlanned(id);
      if (!(await store.vehicles.remove({ _id: id, ...NOT_ON_DELIVERY }))) throw onTheRoad();
    },
  };
}
