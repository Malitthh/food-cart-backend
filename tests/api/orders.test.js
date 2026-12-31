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
const ALLOWED = {
  pending: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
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
    const vehicle = await world.addVehicle();
    const move = (body) => employee.post(`/staff/orders/${order.id}/status`, body);

    await move({ status: 'processing' });
    const { data: shipped } = await move({ status: 'shipped', vehicleId: vehicle.id });
    const busy = await employee.get('/staff/vehicles?status=on-delivery');
    await move({ status: 'delivered' });

    expect(shipped.vehicle).toEqual({ id: vehicle.id, plate: vehicle.plate });
    expect(busy.data.map((row) => row.id)).toEqual([vehicle.id]);
    expect((await employee.get('/staff/vehicles?status=free')).data.map((row) => row.id)).toEqual([
      vehicle.id,
    ]);
    const { data: seen } = await customer.get(`/orders/${order.id}`);
    const staff = { name: employee.user.name, role: 'employee' };
    expect(seen.history.map(({ status, by }) => ({ status, by }))).toEqual([
      { status: 'pending', by: { name: customer.user.name, role: 'customer' } },
      { status: 'processing', by: staff },
      { status: 'shipped', by: staff },
      { status: 'delivered', by: staff },
    ]);
  });

  it.each(FORBIDDEN)('refuses %s -> %s and leaves the order alone', async (from, to) => {
    const { order } = await orderOf();
    await world.advance(order, ...PATH_TO[from]);
    const admin = await world.as('admin');
    const vehicleId = to === 'shipped' ? (await world.addVehicle()).id : undefined;

    const { status, error } = await admin.post(`/staff/orders/${order.id}/status`, { status: to, vehicleId });

    expect([status, error.code]).toEqual([409, 'CONFLICT']);
    expect((await admin.get(`/staff/orders/${order.id}`)).data.status).toBe(from);
  });

  it.each([
    ['without a vehicle', async () => ({ status: 'shipped' }), 400],
    ['with a vehicle that does not exist', async () => ({ status: 'shipped', vehicleId: UNKNOWN_ID }), 404],
    ['with a vehicle for another step', async () => ({ status: 'cancelled', vehicleId: UNKNOWN_ID }), 400],
  ])('refuses a step %s', async (_name, body, expected) => {
    const { order } = await orderOf();
    await world.advance(order, 'processing');
    const employee = await world.as('employee');
    const { status } = await employee.post(`/staff/orders/${order.id}/status`, await body());
    expect(status).toBe(expected);
    expect((await employee.get(`/staff/orders/${order.id}`)).data.status).toBe('processing');
  });

  it('gives one vehicle to only one of two orders', async () => {
    const orders = [(await orderOf()).order, (await orderOf()).order];
    for (const order of orders) await world.advance(order, 'processing');
    const employee = await world.as('employee');
    const { id: vehicleId } = await world.addVehicle();

    const answers = await Promise.all(
      orders.map((order) =>
        employee.post(`/staff/orders/${order.id}/status`, { status: 'shipped', vehicleId }),
      ),
    );

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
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

  it('also when the supplier filled the store to the limit meanwhile', async () => {
    const { product, customer, order } = await orderOf(3, 100_000);
    const employee = await world.as('employee');
    await employee.post(`/staff/products/${product.id}/stock`, { change: 3, reason: 'New harvest' });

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
