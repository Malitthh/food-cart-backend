import { describe, expect, it } from 'vitest';
import { ownOrderView } from '../../src/http/views.js';
import { ORDER_STATES } from '../../src/rules/order-states.js';
import { orderStep } from '../../src/schemas/input.js';
import { UNKNOWN_ID } from '../support/data.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const orders = () => shop.services.orders;

const PATH_TO = {
  pending: [],
  processing: ['processing'],
  shipped: ['processing', 'shipped'],
  delivered: ['processing', 'shipped', 'delivered'],
  cancelled: ['cancelled'],
};
/** What staff may do by hand. The other steps happen on a run. */
const BY_STAFF = ['processing', 'cancelled'];
const ALLOWED = {
  pending: ['processing', 'cancelled'],
  processing: ['cancelled'],
  shipped: [],
  delivered: [],
  cancelled: [],
};
const PAIRS = ORDER_STATES.flatMap((from) => BY_STAFF.map((to) => [from, to]));

async function orderOf(quantity = 1, stock = 10) {
  const product = await shop.sell({ stock });
  const customer = await shop.as('customer');
  return { product, customer, order: await shop.buy(customer, [[product, quantity]]) };
}
const cancel = (customer, order) => orders().cancelOwn(customer, idOf(order));

describe('R5 the life of an order', () => {
  it('goes from the basket to the door, and remembers who did what', async () => {
    const { customer, order } = await orderOf();
    await shop.advance(order, 'processing', 'shipped', 'delivered');
    const { history } = ownOrderView(await orders().getOwn(customer, idOf(order)));
    // The buyer learns what happened, and not who of our people did it.
    expect(history.map(({ status, by }) => [status, by.role, by.name])).toEqual([
      ['pending', 'customer', customer.name],
      ['processing', 'admin', null],
      ['shipped', 'driver', null],
      ['delivered', 'driver', null],
    ]);
  });

  it.each(PAIRS)('%s -> %s by staff', async (from, to) => {
    const { order } = await orderOf();
    await shop.advance(order, ...PATH_TO[from]);
    const isAllowed = ALLOWED[from].includes(to);
    const work = orders().changeStatus(await shop.as('admin'), idOf(order), { status: to });
    expect(isAllowed ? (await work).status : await refusal(work)).toEqual(isAllowed ? to : ['CONFLICT']);
    expect((await shop.orderNow(order)).status).toBe(isAllowed ? to : from);
  });

  it('has steps that staff cannot even name, because they happen on a run', () => {
    const named = ORDER_STATES.filter((status) => orderStep.safeParse({ status }).success);
    expect(named.sort()).toEqual([...BY_STAFF].sort());
  });
});

describe('R1 a cancelled order gives its stock back', () => {
  it.each(['pending', 'processing'])('from %s', async (from) => {
    const { product, order } = await orderOf(3);
    await shop.advance(order, ...PATH_TO[from]);
    expect(await shop.stockOf(product)).toBe(7);
    await shop.advance(order, 'cancelled');
    expect([await shop.stockOf(product), await shop.shelfOf(product)]).toEqual([10, 10]);
  });

  it('only once, also when the customer and staff cancel in overlapping calls', async () => {
    const { product, customer, order } = await orderOf(3);
    const answers = await together(cancel(customer, order), shop.advance(order, 'cancelled'));
    expect(answers).toEqual(['CONFLICT', 'ok']);
    expect(await refusal(cancel(customer, order))).toEqual(['CONFLICT']);
    expect(await shop.stockOf(product)).toBe(10);
  });

  it('also when the shelf was filled to the limit meanwhile', async () => {
    const { product, customer, order } = await orderOf(3, 100_000);
    await shop.count(product, 3);
    await cancel(customer, order);
    expect(await shop.stockOf(product)).toBe(100_003);
  });

  it('but the customer is too late once staff started', async () => {
    const { product, customer, order } = await orderOf(3);
    await shop.advance(order, 'processing');
    expect(await refusal(cancel(customer, order))).toEqual(['CONFLICT']);
    expect(await shop.stockOf(product)).toBe(7);
  });
});

describe('R3 orders of other people', () => {
  it('look like orders that do not exist', async () => {
    const { order } = await orderOf();
    const stranger = await shop.as('customer');
    const why = (work) => work.catch(({ code, message }) => [code, message]);
    const unknown = await why(orders().getOwn(stranger, UNKNOWN_ID));
    expect(unknown[0]).toBe('NOT_FOUND');
    expect(await why(orders().getOwn(stranger, idOf(order)))).toEqual(unknown);
    expect(await why(cancel(stranger, order))).toEqual(unknown);
    expect((await orders().listOwn(stranger, PAGE)).rows).toEqual([]);
  });
});

describe('R5 staff find an order', () => {
  it('by number, by e-mail and by state', async () => {
    const { customer, order } = await orderOf();
    shop.time.now = new Date(shop.time.now.getTime() + 60_000);
    const { order: other } = await orderOf();
    await shop.advance(other, 'processing');
    const admin = await shop.as('admin');
    const find = async (query) => (await orders().listAll(admin, { ...PAGE, ...query })).rows.map(idOf);

    expect(await find({ q: order.number })).toEqual([idOf(order)]);
    expect(await find({ q: customer.email.toUpperCase() })).toEqual([idOf(order)]);
    expect(await find({ q: '.*' })).toEqual([]);
    expect(await find({ status: 'processing' })).toEqual([idOf(other)]);
    expect(await find({})).toEqual([idOf(other), idOf(order)]);
  });
});
