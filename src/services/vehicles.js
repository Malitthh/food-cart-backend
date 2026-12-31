import { conflict, notFound } from '../errors.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';

const NOT_ON_DELIVERY = Object.freeze({ status: { $ne: 'on-delivery' } });

export function createVehicleService({ store }) {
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
    list: ({ status, ...paging }) =>
      findPage(store.vehicles, status ? { status } : {}, { ...paging, sort: { plate: 1 } }),

    create: (input) => refuseSamePlate(() => store.vehicles.insert({ ...input, status: 'free' })),

    async edit(id, changes) {
      const filter = { _id: id, ...(changes.status && NOT_ON_DELIVERY) };
      const vehicle = await refuseSamePlate(() => store.vehicles.update(filter, { $set: changes }));
      return vehicle ?? explainMiss(id);
    },

    async remove(id) {
      if (!(await store.vehicles.remove({ _id: id, ...NOT_ON_DELIVERY }))) await explainMiss(id);
    },
  };
}
