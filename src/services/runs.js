import { conflict, invalidField, notFound } from '../errors.js';
import { newCode } from '../rules/codes.js';
import { dayOf } from '../rules/days.js';
import { hasRoom, isNearStore, reaches } from '../rules/carry.js';
import { nearestFirst } from '../rules/route.js';
import { needsPlate } from '../rules/space.js';
import { isDuplicate } from '../store/types.js';
import { findPage } from './lists.js';
import { ownBuilding, refuseForeign } from './reach.js';
import { wayOf } from './stops.js';
import { toPlace } from './warehouses.js';

const READY = Object.freeze({ status: 'processing', runId: null, arrived: true });
/** Bringing the food: a store plans a run, the driver drives it, and the orders follow along. */
export function createRunService({ store, orders: orderService, payouts, notices, clock }) {
  /** A driver has the own runs, a store those from its building, and the admin all of them. */
  function own(user) {
    if (user.role === 'driver') return { 'driver.id': user._id };
    const building = ownBuilding(user);
    return building ? { 'warehouse.id': building } : {};
  }

  const working = Object.freeze({ role: 'driver', active: true, approved: true });

  async function get(source, user, id) {
    const run = await source.runs.findOne({ $and: [{ _id: id }, own(user)] });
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
  async function chooseWarehouse(tx, user, orders) {
    const ids = new Set(orders.map(({ warehouse }) => String(warehouse.id)));
    for (const id of ids) refuseForeign(user, id, 'The order');
    if (ids.size > 1) throw conflict('These orders are in different stores. Plan a run for each.');
    return tx.warehouses.findOne({ _id: [...ids][0] });
  }

  async function chooseDriver(tx, id, warehouse) {
    const driver = await tx.users.findOne({ _id: id, ...working });
    if (!driver || !isNearStore(driver, warehouse)) throw notFound('The driver');
    return driver;
  }

  /** One of the store, or the one of this driver. Who came without a driver licence never gets a van. */
  async function chooseVehicle(tx, id, { warehouse, driver, orders }) {
    if (!needsPlate(driver.ride)) {
      if (String(id) !== String(driver._id)) {
        throw conflict(`${driver.name} has shown us no driver licence, so a vehicle is not possible.`);
      }
      if (orders.every(({ address }) => reaches(driver.ride, warehouse, address))) {
        return { id: driver._id, plate: '', type: driver.ride };
      }
      throw conflict(`${driver.name} has no engine, and a door here is too far away.`);
    }
    const vehicle = await tx.vehicles.findOne({ _id: id });
    if (!vehicle) throw notFound('The vehicle');
    const owner = String(vehicle.driverId ?? vehicle.warehouseId);
    if (owner !== String(vehicle.driverId ? driver._id : warehouse._id)) {
      throw conflict(`This vehicle does not belong to ${warehouse.name} or to this driver.`);
    }
    if (vehicle.status === 'off-road') throw conflict('This vehicle is off the road.');
    return { id: vehicle._id, plate: vehicle.plate, type: vehicle.type };
  }

  /** Writes the run down. Who calls it puts the orders on it. */
  async function lay(tx, { driver, vehicle, orders }) {
    const [{ delivery, warehouse: place }] = orders;
    const warehouse = await tx.warehouses.findOne({ _id: place.id });
    return tx.runs.insert({
      number: newCode('RUN'),
      day: delivery.day,
      window: delivery.window,
      warehouse: toPlace(warehouse),
      driver: { id: driver._id, name: driver.name },
      vehicle,
      status: 'planned',
      ...wayOf(warehouse, orders),
      createdAt: clock(),
    });
  }

  /** Takes a run away that has not started. @returns its orders, which wait for somebody again */
  async function take(tx, filter) {
    const run = await tx.runs.findOne(filter);
    if (!run) throw notFound('The run');
    if (!(await tx.runs.remove({ _id: run._id, status: 'planned' }))) {
      throw conflict('This run has started, so it stays.');
    }
    const orders = [];
    for (const { _id } of await tx.orders.find({ runId: run._id })) {
      orders.push(await tx.orders.update({ _id }, { $set: { runId: null } }));
    }
    return orders;
  }

  /** The van is loaded, so all its orders are on their way. */
  async function loaded(tx, stop, user) {
    for (const { id } of stop.orders) {
      await orderService.move(tx, await tx.orders.findOne({ _id: id }), 'shipped', user);
    }
  }

  /** At the door the order is finished, and only now everybody has earned their part. */
  async function delivered(tx, stop, user) {
    for (const { id } of stop.orders) {
      const order = await tx.orders.findOne({ _id: id });
      if (order.status !== 'shipped') throw conflict('First load everything at the store.');
      await payouts.earn(tx, await orderService.move(tx, order, 'delivered', user), user._id);
    }
  }

  return {
    lay,
    take,

    /** Who can drive, with the own vehicle. A store finds the drivers around it, the nearest first. */
    async drivers(user) {
      const building = ownBuilding(user);
      const warehouse = building && (await store.warehouses.findOne({ _id: building }));
      const all = await store.users.find(working, { sort: { name: 1 } });
      const placed = all.map((driver) => ({ ...driver, ...driver.base }));
      const near = warehouse
        ? nearestFirst(placed, warehouse).filter((driver) => isNearStore(driver, warehouse))
        : placed;
      const vehicles = await store.vehicles.find({ driverId: { $in: near.map(({ _id }) => _id) } });
      return near.map((driver) => ({
        ...driver,
        vehicle: vehicles.find(({ driverId }) => String(driverId) === String(driver._id)) ?? null,
      }));
    },

    list: (user, { day, status, warehouseId, ...paging }) =>
      findPage(
        store.runs,
        {
          ...(day && { day }),
          ...(status && { status }),
          ...(warehouseId && { 'warehouse.id': warehouseId }),
          // Last, so a store that asks for another building still gets its own.
          ...own(user),
        },
        { ...paging, sort: { day: -1, window: -1 } },
      ),
    get: (user, id) => get(store, user, id),

    async plan(user, input) {
      try {
        return await store.transaction(async (tx) => {
          const orders = await chooseOrders(tx, input);
          const warehouse = await chooseWarehouse(tx, user, orders);
          const driver = await chooseDriver(tx, input.driverId, warehouse);
          const vehicle = await chooseVehicle(tx, input.vehicleId, { warehouse, driver, orders });
          if (!hasRoom(vehicle.type, orders)) throw conflict('These orders do not fit. Plan two runs.');
          const run = await lay(tx, { driver, vehicle, orders });
          for (const { _id } of orders) {
            const mine = await tx.orders.update({ _id, runId: null }, { $set: { runId: run._id } });
            if (!mine) throw conflict('Somebody else planned one of these orders a moment ago.');
          }
          await notices.tell(tx, [driver._id], 'run-planned', run);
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
        const orders = await take(tx, { _id: run._id });
        await notices.tell(tx, [run.driver.id], 'run-removed', run);
        for (const order of orders) await notices.tellDrivers(tx, order, { except: run.driver.id });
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
        const isParked = needsPlate(run.vehicle.type);
        if (isParked && !(await tx.vehicles.update(free, { $set: { status: 'on-delivery' } }))) {
          throw conflict('This vehicle is not free. Please call the store.');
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
