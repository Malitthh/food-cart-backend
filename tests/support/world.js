import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createAccountService } from '../../src/services/accounts.js';
import { createPasswords } from '../../src/services/passwords.js';
import { createWarehouseService } from '../../src/services/warehouses.js';
import { createMemoryStore } from '../../src/store/memory.js';
import { prepareStore } from '../../src/store/types.js';
import { createClient } from './client.js';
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

// Far too weak for real use, but the tests sign in hundreds of times.
export const cheapPasswords = createPasswords({ N: 16, r: 1, p: 1 });

/** An empty store: in-process, or a new database when MONGO_TEST_URL names a server. */
export async function openStore() {
  const server = process.env.MONGO_TEST_URL;
  let store = createMemoryStore();
  if (server) {
    const { connectMongoStore } = await import('../../src/store/mongo.js');
    const url = new URL(server);
    url.pathname = `/test-${randomUUID()}`;
    store = await connectMongoStore(url.href);
  }
  await prepareStore(store);
  return store;
}

function createLog() {
  const errors = [];
  return { errors, error: (entry) => errors.push(entry) };
}

/** A Friday morning in Brisbane, with two delivery times left today. So no test depends on the time of day. */
const MORNING = '2026-05-01T09:30:00+10:00';

/** A running API with nobody in it. Close it after the test. */
export async function createWorld({ now = MORNING, settings = {}, breakStore = (store) => store } = {}) {
  const store = await openStore();
  const time = { now: new Date(now) };
  const clock = () => time.now;
  const log = createLog();
  const config = {
    ...loadConfig({ NODE_ENV: 'test' }),
    signupsPerHour: 1000,
    requestsPerMinute: 1_000_000,
    ...settings,
  };
  const app = createApp({ store: breakStore(store), config, clock, log, passwords: cheapPasswords });
  const server = app.listen(0);
  await once(server, 'listening');
  const url = `http://localhost:${server.address().port}`;
  const accounts = createAccountService({ store, passwords: cheapPasswords, clock });
  const { create: addWarehouse } = createWarehouseService({ store });
  /** The nearest warehouse of everybody, unless a test adds others. */
  const { _id } = await addWarehouse(warehouseInput());
  const home = { id: String(_id) };
  const guest = () => createClient(url);

  /** A new account with this role, signed in through the real login. */
  async function as(role) {
    const email = uniqueEmail(role);
    await accounts.createUser({ name: `Test ${role}`, email, password: PASSWORD, role });
    const client = guest();
    const { data } = await client.post('/auth/login', { email, password: PASSWORD });
    return { ...client, user: data };
  }

  /** A farmer who may sell, because we know the farm. */
  async function farmer(changes) {
    const client = await as('farmer');
    await client.put('/farm', farmInput(changes));
    return client;
  }

  /** A restaurant that may buy, because we know the business. */
  async function restaurant() {
    const client = await as('restaurant');
    await client.put('/business', businessInput());
    return client;
  }

  const helpers = new Map();
  const helper = (role) => {
    if (!helpers.has(role)) helpers.set(role, role === 'farmer' ? farmer() : as(role));
    return helpers.get(role);
  };

  /** Another city. */
  async function warehouse(changes) {
    const { _id: id, name, town } = await addWarehouse(warehouseInput(changes));
    return { id: String(id), name, town };
  }

  /** Somebody counted: changes what lies on one shelf, in as many steps as it needs. */
  async function count(product, change, shelf = home) {
    const step = Math.sign(change) * Math.min(Math.abs(change), 2000);
    const body = { warehouseId: shelf.id, change: step, reason: 'Counted' };
    const answer = await (await helper('employee')).post(`/staff/products/${product.id}/stock`, body);
    if (step === change || answer.status >= 400) return answer;
    return count(product, change - step, shelf);
  }

  const shelfOf = async ({ id: productId }, { id: warehouseId } = home) =>
    (await store.shelves.findOne({ productId, warehouseId }))?.quantity ?? 0;

  /** A product that customers can buy, made the way it happens in real life. */
  async function sell({ stock = 20, ...changes } = {}, seller) {
    const owner = seller ?? (await helper('farmer'));
    const { data } = await owner.post('/farm/products', productInput(changes));
    await (await helper('employee')).post(`/staff/products/${data.id}/approve`);
    if (stock > 0) await count(data, stock);
    return data;
  }

  /** What there really is. The shop shows less, see tests/api/privacy.test.js. */
  const stockOf = async ({ id }) => (await store.products.findOne({ _id: id })).stock;

  /** The first delivery time with a free place. */
  async function openTime() {
    const { data: days } = await guest().get(`/delivery/slots?warehouseId=${home.id}`);
    const [first] = days.flatMap(({ day, windows }) =>
      windows.filter(({ open }) => open).map(({ window }) => ({ day, window })),
    );
    return first;
  }

  /** @param {[{ id: string }, number][]} basket */
  const buy = async (customer, basket, { key = randomUUID(), address = addressInput(), ...more } = {}) => {
    const items = basket.map(([product, quantity]) => ({ productId: product.id, quantity }));
    const body = { items, address, delivery: await openTime(), ...more };
    return customer.post('/orders', body, { 'Idempotency-Key': key });
  };

  const addVehicle = async (changes) =>
    (
      await (
        await helper('employee')
      ).post('/staff/vehicles', vehicleInput({ warehouseId: home.id, ...changes }))
    ).data;

  /** Puts orders of one delivery time on a run, with a driver and a vehicle of its own. */
  async function planRun(orders, { driver, vehicle, type = 'lorry' } = {}) {
    const person = driver ?? (await as('driver'));
    const { id: vehicleId } = vehicle ?? (await addVehicle({ type }));
    const body = {
      ...orders[0].delivery,
      driverId: person.user.id,
      vehicleId,
      orderIds: orders.map(({ id }) => id),
    };
    const answer = await (await helper('employee')).post('/staff/runs', body);
    return { ...answer, driver: person, run: answer.data };
  }

  /** The driver finishes every open stop of this kind. */
  async function finishStops({ driver, run }, kind) {
    for (const [stop, { kind: own }] of run.stops.entries()) {
      if (own === kind) must(await driver.post(`/driver/runs/${run.id}/stops`, { stop }));
    }
  }

  /** A helper that fails quietly would make a wrong test look right. */
  function must(answer) {
    if (answer.status >= 400) throw new Error(`A test helper failed: ${answer.error.message}`);
    return answer;
  }

  const running = new Map();
  const steps = {
    async shipped(order) {
      const planned = must(await planRun([order]));
      running.set(order.id, planned);
      must(await planned.driver.post(`/driver/runs/${planned.run.id}/start`));
      await finishStops(planned, 'warehouse');
    },
    delivered: (order) => finishStops(running.get(order.id), 'home'),
  };

  /** Brings an order through the given steps, each done by the person who does it in real life. */
  async function advance(order, ...names) {
    const employee = await helper('employee');
    let answer;
    for (const status of names) {
      if (steps[status]) await steps[status](order);
      else answer = await employee.post(`/staff/orders/${order.id}/status`, { status });
    }
    return steps[names.at(-1)] ? employee.get(`/staff/orders/${order.id}`) : answer;
  }

  async function close() {
    server.closeAllConnections();
    server.close();
    await store.close();
  }

  return {
    url,
    app,
    store,
    log,
    time,
    home,
    warehouse,
    count,
    shelfOf,
    guest,
    as,
    farmer,
    restaurant,
    sell,
    stockOf,
    openTime,
    buy,
    addVehicle,
    planRun,
    finishStops,
    advance,
    close,
  };
}
