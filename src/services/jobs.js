import { conflict, notFound } from '../errors.js';
import { canBring, hasRoom } from '../rules/carry.js';
import { dayOf } from '../rules/days.js';
import { startsAt } from '../rules/delivery.js';
import { wayKm } from '../rules/route.js';
import { needsPlate } from '../rules/space.js';
import { wayOf } from './stops.js';

const OPEN = Object.freeze({ status: 'processing', runId: null, arrived: true });
const SOONEST_FIRST = Object.freeze({ 'delivery.day': 1, 'delivery.window': 1, createdAt: 1 });
const MOST = 50;
const wholeWay = ({ toStoreKm, toDoorKm }) => toStoreKm + toDoorKm;
const GONE = 'Somebody else took this job a moment ago.';

/** Orders that wait for somebody to bring them. Who is near sees them, and the first to say yes has the job. */
export function createJobService({ store, runs, notices, clock }) {
  const isInTime = ({ delivery }) => startsAt(delivery) > clock();

  const sameTime = (driver, { delivery: { day, window } }) => ({ 'driver.id': driver._id, day, window });

  /** A second order fits on the same way only before the first one is loaded, and from the same store. */
  const fits = (driver, run, order, loaded) =>
    run.status === 'planned' &&
    String(run.warehouse.id) === String(order.warehouse.id) &&
    hasRoom(driver.ride, [...loaded, order]);

  async function isFree(source, driver, order) {
    const run = await source.runs.findOne(sameTime(driver, order));
    return !run || fits(driver, run, order, await source.orders.find({ runId: run._id }));
  }

  async function ownVehicle(tx, driver) {
    // On foot or by bicycle the person is the vehicle, so the same rules count: one run at a time.
    if (!needsPlate(driver.ride)) return { id: driver._id, plate: '', type: driver.ride };
    const vehicle = await tx.vehicles.findOne({ driverId: driver._id });
    if (!vehicle || vehicle.status === 'off-road') throw conflict('Your vehicle is off the road.');
    return { id: vehicle._id, plate: vehicle.plate, type: vehicle.type };
  }

  async function addTo(tx, run, order) {
    const warehouse = await tx.warehouses.findOne({ _id: order.warehouse.id });
    const orders = [...(await tx.orders.find({ runId: run._id })), order];
    return tx.runs.update({ _id: run._id, status: 'planned' }, { $set: wayOf(warehouse, orders) });
  }

  return {
    /** What is due today comes first, then the shortest way for this person, then what is due first. */
    async list(driver) {
      const open = await store.orders.find(OPEN, { sort: SOONEST_FIRST });
      const able = open.filter((order) => isInTime(order) && canBring(driver, order.warehouse, order));
      const today = dayOf(clock());
      const isLater = ({ delivery }) => Number(delivery.day !== today);
      const free = [];
      for (const order of able) if (await isFree(store, driver, order)) free.push(order);
      return free
        .map((order) => ({
          ...order,
          toStoreKm: wayKm(driver.base, order.warehouse),
          toDoorKm: wayKm(order.warehouse, order.address),
        }))
        .sort((one, other) => isLater(one) - isLater(other) || wholeWay(one) - wholeWay(other))
        .slice(0, MOST);
    },

    take: (driver, orderId) =>
      store.transaction(async (tx) => {
        const order = await tx.orders.findOne({ _id: orderId });
        // Who could not see the job does not learn from here that the order exists.
        if (!order || !canBring(driver, order.warehouse, order)) throw notFound('The job');
        if (order.status !== 'processing' || order.runId || !order.arrived) throw conflict(GONE);
        if (!isInTime(order)) throw conflict('The time of this delivery has begun. Call the store.');
        // Two jobs at the same moment write the same person, so the second one counts the first.
        await tx.users.update({ _id: driver._id }, { $inc: { turns: 1 } });
        if (!(await isFree(tx, driver, order))) throw conflict('You are on another way at this time.');
        const known = await tx.runs.findOne(sameTime(driver, order));
        const run = known
          ? await addTo(tx, known, order)
          : await runs.lay(tx, { driver, vehicle: await ownVehicle(tx, driver), orders: [order] });
        const mine = { _id: order._id, status: 'processing', runId: null };
        if (!(await tx.orders.update(mine, { $set: { runId: run._id } }))) throw conflict(GONE);
        await notices.tellStore(tx, order.warehouse.id, 'order-taken', order);
        await notices.tell(tx, [order.customer.id], 'order-taken', order);
        return run;
      }),

    /** Something came up. The orders are open again at once, and the others around hear of it. */
    giveBack: (driver, runId) =>
      store.transaction(async (tx) => {
        const orders = await runs.take(tx, { _id: runId, 'driver.id': driver._id });
        for (const order of orders) {
          await notices.tellStore(tx, order.warehouse.id, 'job-given-back', order);
          await notices.tellDrivers(tx, order, { except: driver._id });
        }
      }),
  };
}
