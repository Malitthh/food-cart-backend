import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach } from 'vitest';
import { AppError } from '../../src/errors.js';
import * as input from '../../src/schemas/input.js';
import { newRun, newVehicle } from '../../src/schemas/runs.js';
import { createServices } from '../../src/services/index.js';
import { locate } from '../../src/services/locate.js';
import { createPasswords } from '../../src/services/passwords.js';
import { createMemoryStore } from '../../src/store/memory.js';
import { prepareStore } from '../../src/store/types.js';
import {
  PASSWORD,
  addressInput,
  businessInput,
  farmInput,
  productInput,
  uniqueEmail,
  vehicleInput,
  warehouseInput,
} from './data.js';

// Far too weak for real use, but the tests make hundreds of accounts.
export const cheapPasswords = createPasswords({ N: 16, r: 1, p: 1 });

/** An empty store in the program. No test in this repo needs a database. */
export async function openStore() {
  const store = createMemoryStore();
  await prepareStore(store);
  return store;
}

/** A Friday morning in Brisbane, with two delivery times left today. So no test depends on the time of day. */
const MORNING = '2026-05-01T09:30:00+10:00';
export const PAGE = Object.freeze({ page: 1, pageSize: 48 });
export const COAST = Object.freeze({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
export const idOf = ({ _id }) => String(_id);

/** Work that must be refused. Answers why: the code, and the fields it names. */
export async function refusal(work) {
  const error = await work.then(
    () => new Error('This was not refused'),
    (reason) => reason,
  );
  if (!(error instanceof AppError)) throw error;
  return [error.code, ...Object.keys(error.details.fields ?? {})];
}

/** Several calls that wait for each other only inside the store: "ok", or the code of the refusal. */
export async function together(...works) {
  const results = await Promise.allSettled(works);
  return results.map(({ reason }) => (reason ? (reason.code ?? String(reason)) : 'ok')).sort();
}

/** The services on an empty store, with nobody in it. There is no server: a test calls the functions. */
export async function openShop({ now = MORNING } = {}) {
  const store = await openStore();
  const time = { now: new Date(now) };
  const services = createServices({ store, clock: () => time.now, passwords: cheapPasswords });
  const { accounts, farms, orders, products, runs, shelves, vehicles } = services;

  /** The account as it is now. The server reads it again for every request too. */
  const fresh = ({ _id }) => store.users.findOne({ _id });
  /** A store as an approval makes it. */
  async function warehouse(changes) {
    const { town, postalCode, ...details } = warehouseInput(changes);
    const { name, ...point } = locate({ name: town, postalCode }, { name: 'town', postalCode: 'postalCode' });
    return store.warehouses.insert({ ...details, ...point, town: name, active: true });
  }
  /** The nearest store of everybody, unless a test adds others. */
  const home = await warehouse();
  const { lat, lng, town, postalCode } = home;
  /** What an approval writes into the account. Without anything else, people work at the nearest store. */
  const OPENED = {
    store: { warehouseId: home._id },
    driver: { ride: 'van', base: { town, postalCode, lat, lng } },
  };
  /** An account that is open already. How somebody gets there is tested in applications.test.js. */
  const as = (role, changes) =>
    accounts.createUser({
      ...{ name: `Test ${role}`, email: uniqueEmail(role), password: PASSWORD, role, approved: true },
      ...OPENED[role],
      ...changes,
    });
  /** A farmer who may sell, because we know the farm. */
  async function farmer(changes) {
    const user = await as('farmer');
    await farms.save(user, input.farm.parse(farmInput(changes)));
    return user;
  }
  /** A restaurant that may buy, because we know the business. */
  async function restaurant() {
    const user = await as('restaurant');
    await accounts.saveBusiness(user, input.business.parse(businessInput()));
    return fresh(user);
  }

  const helpers = new Map();
  const helper = (role) => {
    if (!helpers.has(role)) helpers.set(role, role === 'farmer' ? farmer() : as(role));
    return helpers.get(role);
  };

  /** Somebody counted: changes what lies on one shelf, in as many steps as it needs. */
  async function count({ _id }, change, shelf = home) {
    const step = Math.sign(change) * Math.min(Math.abs(change), 2000);
    const counted = { warehouseId: idOf(shelf), change: step, reason: 'Counted' };
    await shelves.correct(await helper('admin'), String(_id), counted);
    if (step !== change) await count({ _id }, change - step, shelf);
  }
  const shelfOf = async (product, shelf = home) =>
    (await store.shelves.findOne({ productId: product._id, warehouseId: shelf._id }))?.quantity ?? 0;
  const stockOf = async ({ _id }) => (await store.products.findOne({ _id })).stock;

  /** A draft of a farmer, with everything that the form fills in by itself. */
  const draft = (owner, changes) => products.create(owner, input.newProduct.parse(productInput(changes)));
  /** A product that customers can buy, made the way it happens in real life. */
  async function sell({ stock = 20, ...changes } = {}, seller) {
    const product = await draft(seller ?? (await helper('farmer')), changes);
    await products.approve(idOf(product));
    if (stock > 0) await count(product, stock);
    return product;
  }

  /** The first delivery time with a free place. */
  async function openTime() {
    const days = await services.delivery.list({ warehouse: { id: idOf(home) }, km: 0, transferKm: null });
    const free = ({ windows }) => windows.find(({ open }) => open);
    const first = days.find(free);
    return { day: first.day, window: free(first).window };
  }

  const linesOf = (basket) => basket.map(([product, quantity]) => ({ productId: idOf(product), quantity }));
  /** @param {[object, number][]} basket @returns {Promise<{ order: any, created: boolean }>} */
  async function checkout(buyer, basket, { key = randomUUID(), address = addressInput(), ...more } = {}) {
    const sent = { items: linesOf(basket), address, delivery: await openTime(), ...more };
    return orders.checkout(await fresh(buyer), input.newOrder.parse(sent), key);
  }
  const buy = async (...sent) => (await checkout(...sent)).order;

  const addVehicle = async (changes) =>
    vehicles.create(
      await helper('admin'),
      newVehicle.parse(vehicleInput({ warehouseId: idOf(home), ...changes })),
    );

  /** Puts orders of one delivery time on a run, with a driver and a vehicle of its own. */
  async function planRun(own, { driver, vehicle, type = 'lorry' } = {}) {
    const person = driver ?? (await as('driver'));
    const van = vehicle ?? (await addVehicle({ type }));
    const ids = { driverId: idOf(person), vehicleId: idOf(van), orderIds: own.map(idOf) };
    return {
      driver: person,
      run: await runs.plan(await helper('admin'), newRun.parse({ ...own[0].delivery, ...ids })),
    };
  }
  /** The driver finishes every stop of this kind. */
  async function finishStops({ driver, run }, kind) {
    for (const [stop, { kind: own }] of run.stops.entries()) {
      if (own === kind) await runs.finishStop(driver, idOf(run), { stop });
    }
  }

  const running = new Map();
  const steps = {
    async shipped(order) {
      const planned = await planRun([order]);
      running.set(idOf(order), planned);
      await runs.start(planned.driver, idOf(planned.run));
      await finishStops(planned, 'warehouse');
    },
    delivered: (order) => finishStops(running.get(idOf(order)), 'home'),
  };
  const orderNow = (order) => helper('admin').then((admin) => orders.getAny(admin, idOf(order)));
  /** Brings an order through the given steps, each done by the person who does it in real life. */
  async function advance(order, ...names) {
    const admin = await helper('admin');
    for (const status of names) {
      if (steps[status]) await steps[status](order);
      else await orders.changeStatus(admin, idOf(order), { status });
    }
    return orderNow(order);
  }

  return {
    ...{ store, services, time, home, fresh, as, farmer, restaurant, warehouse, count, shelfOf, stockOf },
    ...{ draft, sell, openTime, linesOf, checkout, buy, addVehicle, planRun, finishStops, advance, orderNow },
  };
}

/** Gives each test its own empty shop, so tests can run in any order. */
export function useShop(options) {
  const holder = {};
  beforeEach(async () => {
    Object.assign(holder, await openShop(options));
  });
  afterEach(() => holder.store.close());
  return holder;
}
