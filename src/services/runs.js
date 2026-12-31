import { conflict, invalidField, notFound } from '../errors.js';
import { newCode } from '../rules/codes.js';
import { dayOf } from '../rules/days.js';
import { planHomes, roadKm } from '../rules/route.js';
import { PLACES_IN } from '../rules/space.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';
import { toPlace } from './warehouses.js';

const READY = Object.freeze({ status: 'processing', runId: null, arrived: true });
const toItem = ({ name, unit, quantity }) => ({ name, unit, quantity });

/** Where the driver loads everything. */
const warehouseStop = (orders, { name, phone, line1, town, postalCode, lat, lng }) => ({
  kind: 'warehouse',
  name,
  phone,
  line1,
  city: town,
  postalCode,
  lat,
  lng,
  orders: orders.map(({ _id, number, items }) => ({ id: _id, number, items: items.map(toItem) })),
});

/** One stop for each door, also when the same door ordered twice. */
function homeStops(orders) {
  const doors = Map.groupBy(orders, ({ address }) => JSON.stringify(address));
  return [...doors.values()].map((own) => ({
    kind: 'home',
    ...own[0].address,
    // Homes pay at the door, so the driver must know how much.
    cashCents: own.reduce((sum, { totalCents }) => sum + totalCents, 0),
    orders: own.map(({ _id, number, items }) => ({ id: _id, number, items: items.map(toItem) })),
  }));
}

/** Bringing the food: staff plan a run, the driver drives it, and the orders follow along. */
export function createRunService({ store, orders: orderService, payouts, clock }) {
  const own = (user) => (user.role === 'driver' ? { 'driver.id': user._id } : {});

  async function get(source, user, id) {
    const run = await source.runs.findOne({ _id: id, ...own(user) });
    if (!run) throw notFound('The run');
    return run;
  }

  async function chooseOrders(tx, { day, window, orderIds }) {
    const free = { ...READY, 'delivery.day': day, 'delivery.window': window };
    const orders = await tx.orders.find({ _id: { $in: orderIds }, ...free });
    if (orders.length === orderIds.length) return orders;
    throw conflict(
      'An order here is not accepted, waits for goods, has another delivery time, or is already on a run.',
    );
  }

  /** Everything is loaded in one building, so all orders of a run belong to it. */
  async function chooseWarehouse(tx, orders) {
    const ids = new Set(orders.map(({ warehouse }) => String(warehouse.id)));
    if (ids.size > 1) throw conflict('These orders are in different warehouses. Plan a run for each.');
    return tx.warehouses.findOne({ _id: [...ids][0] });
  }

  async function chooseVehicle(tx, id, warehouse, orders) {
    const vehicle = await tx.vehicles.findOne({ _id: id });
    if (!vehicle) throw notFound('The vehicle');
    if (String(vehicle.warehouseId) !== String(warehouse._id)) {
      throw conflict(`This vehicle does not belong to ${warehouse.name}.`);
    }
    if (vehicle.status === 'off-road') throw conflict('This vehicle is off the road.');
    const places = orders.reduce((sum, order) => sum + order.places, 0);
    const room = PLACES_IN[vehicle.type];
    if (places > room) throw conflict(`These orders need ${places} places. This vehicle has ${room}.`);
    return { id: vehicle._id, plate: vehicle.plate, type: vehicle.type };
  }

  /** The van is loaded, so all its orders are on their way. */
  async function loaded(tx, stop, user) {
    for (const { id } of stop.orders) {
      await orderService.move(tx, await tx.orders.findOne({ _id: id }), 'shipped', user);
    }
  }

  /** At the door the order is finished, and only now the farms have earned their money. */
  async function delivered(tx, stop, user) {
    for (const { id } of stop.orders) {
      const order = await tx.orders.findOne({ _id: id });
      if (order.status !== 'shipped') throw conflict('First load everything at the warehouse.');
      await payouts.earn(tx, await orderService.move(tx, order, 'delivered', user));
    }
  }

  return {
    drivers: () => store.users.find({ role: 'driver', active: true }, { sort: { name: 1 } }),

    list: (user, { day, status, warehouseId, ...paging }) =>
      findPage(
        store.runs,
        {
          ...own(user),
          ...(day && { day }),
          ...(status && { status }),
          ...(warehouseId && { 'warehouse.id': warehouseId }),
        },
        { ...paging, sort: { day: -1, window: -1 } },
      ),
    get: (user, id) => get(store, user, id),

    async plan(input) {
      try {
        return await store.transaction(async (tx) => {
          const driver = await tx.users.findOne({ _id: input.driverId, role: 'driver', active: true });
          if (!driver) throw notFound('The driver');
          const orders = await chooseOrders(tx, input);
          const warehouse = await chooseWarehouse(tx, orders);
          const vehicle = await chooseVehicle(tx, input.vehicleId, warehouse, orders);
          const stops = [warehouseStop(orders, warehouse), ...planHomes(warehouse, homeStops(orders))];
          const run = await tx.runs.insert({
            number: newCode('RUN'),
            day: input.day,
            window: input.window,
            warehouse: toPlace(warehouse),
            driver: { id: driver._id, name: driver.name },
            vehicle,
            status: 'planned',
            km: roadKm(stops),
            stops,
            createdAt: clock(),
          });
          for (const { _id } of orders) {
            const mine = await tx.orders.update({ _id, runId: null }, { $set: { runId: run._id } });
            if (!mine) throw conflict('Somebody else planned one of these orders a moment ago.');
          }
          return run;
        });
      } catch (error) {
        if (isDuplicate(error)) throw conflict('This driver or this vehicle already has a run at this time.');
        throw error;
      }
    },

    remove: (user, id) =>
      store.transaction(async (tx) => {
        const run = await get(tx, user, id);
        if (!(await tx.runs.remove({ _id: run._id, status: 'planned' }))) {
          throw conflict('This run has started, so it stays.');
        }
        for (const order of await tx.orders.find({ runId: run._id })) {
          await tx.orders.update({ _id: order._id }, { $set: { runId: null } });
        }
      }),

    start: (user, id) =>
      store.transaction(async (tx) => {
        const run = await get(tx, user, id);
        if (run.day > dayOf(clock())) throw conflict('This run is for another day.');
        // Two starts at once would each find no other run. Both write the driver, so the second one looks again.
        await tx.users.update({ _id: user._id }, { $inc: { turns: 1 } });
        if (await tx.runs.findOne({ 'driver.id': user._id, status: 'driving' })) {
          throw conflict('Finish the run you are driving first.');
        }
        const planned = { _id: run._id, status: 'planned' };
        const started = await tx.runs.update(planned, { $set: { status: 'driving' } });
        if (!started) throw conflict('This run has already started.');
        const free = { _id: run.vehicle.id, status: 'free' };
        if (!(await tx.vehicles.update(free, { $set: { status: 'on-delivery' } }))) {
          throw conflict('This vehicle is not free. Please call the office.');
        }
        return started;
      }),

    finishStop: (user, id, { stop: index }) =>
      store.transaction(async (tx) => {
        const run = await get(tx, user, id);
        if (run.status !== 'driving') throw conflict(`This run is ${run.status}.`);
        const stop = run.stops[index];
        if (!stop) throw invalidField('stop', 'This run has no such stop');
        // Not in the filter: MongoDB finds null under `stops.0.doneAt` also when that stop is done. Of two taps
        // at once, one clashes in the transaction, runs again, and then ends here.
        if (stop.doneAt) throw conflict('This stop is already done.');
        const done = { $set: { [`stops.${index}.doneAt`]: clock() } };
        const changed = await tx.runs.update({ _id: run._id }, done);
        await (stop.kind === 'warehouse' ? loaded : delivered)(tx, stop, user);
        if (changed.stops.some(({ doneAt }) => !doneAt)) return changed;
        await tx.vehicles.update({ _id: run.vehicle.id }, { $set: { status: 'free' } });
        return tx.runs.update({ _id: run._id }, { $set: { status: 'done' } });
      }),
  };
}
