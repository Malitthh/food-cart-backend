import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createAccountService } from '../../src/services/accounts.js';
import { createPasswords } from '../../src/services/passwords.js';
import { createMemoryStore } from '../../src/store/memory.js';
import { prepareStore } from '../../src/store/types.js';
import { createClient } from './client.js';
import { PASSWORD, addressInput, productInput, uniqueEmail, vehicleInput } from './data.js';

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

/** A running API with nobody in it. Close it after the test. */
export async function createWorld({ now, settings = {}, breakStore = (store) => store } = {}) {
  const store = await openStore();
  const time = { now: now && new Date(now) };
  const clock = () => time.now ?? new Date();
  const log = createLog();
  const config = { ...loadConfig({ NODE_ENV: 'test' }), signupsPerHour: 1000, ...settings };
  const app = createApp({ store: breakStore(store), config, clock, log, passwords: cheapPasswords });
  const server = app.listen(0);
  await once(server, 'listening');
  const url = `http://localhost:${server.address().port}`;
  const accounts = createAccountService({ store, passwords: cheapPasswords, clock });
  const guest = () => createClient(url);

  /** A new account with this role, signed in through the real login. */
  async function as(role) {
    const email = uniqueEmail(role);
    await accounts.createUser({ name: `Test ${role}`, email, password: PASSWORD, role });
    const client = guest();
    const { data } = await client.post('/auth/login', { email, password: PASSWORD });
    return { ...client, user: data };
  }

  const helpers = new Map();
  const helper = (role) => {
    if (!helpers.has(role)) helpers.set(role, as(role));
    return helpers.get(role);
  };

  /** A product that customers can buy, made the way it happens in real life. */
  async function sell(changes) {
    const { data } = await (await helper('supplier')).post('/supplier/products', productInput(changes));
    await (await helper('employee')).post(`/staff/products/${data.id}/approve`);
    return data;
  }

  /** What the shop shows as left. */
  const stockOf = async ({ id }) => (await guest().get(`/products/${id}`)).data.stock;

  /** @param {[{ id: string }, number][]} basket */
  const buy = (customer, basket, { key = randomUUID(), address = addressInput() } = {}) => {
    const items = basket.map(([product, quantity]) => ({ productId: product.id, quantity }));
    return customer.post('/orders', { items, address }, { 'Idempotency-Key': key });
  };

  const addVehicle = async (changes) =>
    (await (await helper('employee')).post('/staff/vehicles', vehicleInput(changes))).data;

  /** Moves an order through the given steps and returns the last answer. */
  async function advance(order, ...steps) {
    const employee = await helper('employee');
    let answer;
    for (const status of steps) {
      const vehicleId = status === 'shipped' ? (await addVehicle()).id : undefined;
      answer = await employee.post(`/staff/orders/${order.id}/status`, { status, vehicleId });
    }
    return answer;
  }

  async function close() {
    server.closeAllConnections();
    server.close();
    await store.close();
  }

  return { url, app, store, log, time, guest, as, sell, stockOf, buy, addVehicle, advance, close };
}
