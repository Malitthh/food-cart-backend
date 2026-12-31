import { describe, expect, it } from 'vitest';
import { ORDER_STATES } from '../../src/rules/order-states.js';
import { UNKNOWN_ID } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();

const PATH_TO = {
  pending: [],
  processing: ['processing'],
  shipped: ['processing', 'shipped'],
  delivered: ['processing', 'shipped', 'delivered'],
  cancelled: ['cancelled'],
};
const BY_STAFF = ['processing', 'cancelled'];
/** What staff may do by hand. The other steps happen on a run. */
const ALLOWED = {
  pending: ['processing', 'cancelled'],
  processing: ['cancelled'],
  shipped: [],
  delivered: [],
  cancelled: [],
};
const FORBIDDEN = ORDER_STATES.flatMap((from) =>
  ORDER_STATES.filter((to) => !ALLOWED[from].includes(to)).map((to) => [from, to]),
);

async function orderOf(quantity = 1, stock = 10) {
  const product = await world.sell({ stock });
  const customer = await world.as('customer');
  const { data: order } = await world.buy(customer, [[product, quantity]]);
  return { product, customer, order };
}

describe('R5 the life of an order', () => {
  it('goes from the basket to the door, and remembers who did what', async () => {
    const { customer, order } = await orderOf();
    const employee = await world.as('employee');
    await employee.post(`/staff/orders/${order.id}/status`, { status: 'processing' });
    const planned = await world.planRun([order]);
    await planned.driver.post(`/driver/runs/${planned.run.id}/start`);
    await world.finishStops(planned, 'warehouse');
    await world.finishStops(planned, 'home');

    const { data: seen } = await customer.get(`/orders/${order.id}`);
    // The buyer learns what happened, and not who of our people did it.
    const driver = { name: null, role: 'driver' };
    expect(seen.history.map(({ status, by }) => ({ status, by }))).toEqual([
      { status: 'pending', by: { name: customer.user.name, role: 'customer' } },
      { status: 'processing', by: { name: null, role: 'employee' } },
      { status: 'shipped', by: driver },
      { status: 'delivered', by: driver },
    ]);
  });

  it.each(FORBIDDEN)('refuses %s -> %s by staff and leaves the order alone', async (from, to) => {
    const { order } = await orderOf();
    await world.advance(order, ...PATH_TO[from]);
    const admin = await world.as('admin');

    const { status } = await admin.post(`/staff/orders/${order.id}/status`, { status: to });

    // Only a driver ships and delivers, so staff cannot even name these two steps.
    expect(status).toBe(BY_STAFF.includes(to) ? 409 : 400);
    expect((await admin.get(`/staff/orders/${order.id}`)).data.status).toBe(from);
  });
});

describe('R1 a cancelled order gives its stock back', () => {
  it.each(['pending', 'processing'])('from %s', async (from) => {
    const { product, order } = await orderOf(3);
    await world.advance(order, ...PATH_TO[from]);
    expect(await world.stockOf(product)).toBe(7);

    const { data } = await world.advance(order, 'cancelled');

    expect(data.status).toBe('cancelled');
    expect(await world.stockOf(product)).toBe(10);
  });

  it('only once when the customer and staff cancel together', async () => {
    const { product, customer, order } = await orderOf(3);

    const answers = await Promise.all([
      customer.post(`/orders/${order.id}/cancel`),
      world.advance(order, 'cancelled'),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await world.stockOf(product)).toBe(10);
  });

  it('also when the shelf was filled to the limit meanwhile', async () => {
    const { product, customer, order } = await orderOf(3, 100_000);
    await world.count(product, 3);

    expect((await customer.post(`/orders/${order.id}/cancel`)).status).toBe(200);
    expect(await world.stockOf(product)).toBe(100_003);
  });

  it('but the customer is too late once staff started', async () => {
    const { product, customer, order } = await orderOf(3);
    await world.advance(order, 'processing');

    const { status, error } = await customer.post(`/orders/${order.id}/cancel`);

    expect([status, error.code]).toEqual([409, 'CONFLICT']);
    expect(await world.stockOf(product)).toBe(7);
  });
});

describe('R3 orders of other people', () => {
  it('look like orders that do not exist', async () => {
    const { order } = await orderOf();
    const stranger = await world.as('customer');

    const seen = await stranger.get(`/orders/${order.id}`);
    const unknown = await stranger.get(`/orders/${UNKNOWN_ID}`);
    const cancelled = await stranger.post(`/orders/${order.id}/cancel`);

    expect(seen.status).toBe(404);
    expect(seen.body).toEqual(unknown.body);
    expect(cancelled.status).toBe(404);
    expect((await stranger.get('/orders')).data).toEqual([]);
  });
});

describe('R5 staff find an order', () => {
  it('by number, by e-mail and by state', async () => {
    const { customer, order } = await orderOf();
    world.time.now = new Date(world.time.now.getTime() + 60_000);
    const { order: other } = await orderOf();
    await world.advance(other, 'processing');
    const employee = await world.as('employee');
    const find = async (query) => (await employee.get(`/staff/orders?${query}`)).data.map((row) => row.id);

    expect(await find(`q=${order.number}`)).toEqual([order.id]);
    expect(await find(`q=${encodeURIComponent(customer.user.email.toUpperCase())}`)).toEqual([order.id]);
    expect(await find('status=processing')).toEqual([other.id]);
    expect(await find('')).toEqual([other.id, order.id]);
  });
});
