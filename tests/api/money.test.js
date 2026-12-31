import { describe, expect, it } from 'vitest';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const DAY = 24 * 60 * 60 * 1000;
const deliver = (order) => world.advance(order, 'processing', 'shipped', 'delivered');

describe('R2 bulk prices for restaurants', () => {
  const bulk = { farmCents: 300, bulk: { from: 10, farmCents: 250 } };

  it.each([
    ['restaurant', 9, 360],
    ['restaurant', 10, 275],
    ['customer', 10, 360],
  ])('charges a %s who takes %i the right price', async (role, quantity, priceCents) => {
    const product = await world.sell(bulk);
    const buyer = role === 'restaurant' ? await world.restaurant() : await world.as(role);
    const { data: order } = await world.buy(buyer, [[product, quantity]]);
    expect(order.goodsCents).toBe(priceCents * quantity);
  });

  it('sells nothing to a restaurant without business details, or with a wrong ABN', async () => {
    const product = await world.sell(bulk);
    const buyer = await world.as('restaurant');
    expect((await world.buy(buyer, [[product, 10]])).status).toBe(409);
    const wrong = await buyer.put('/business', { name: 'The Copper Pan', abn: '51 824 753 557' });
    expect([wrong.status, Object.keys(wrong.error.fields)]).toEqual([400, ['abn']]);
  });
});

describe('R2 Pipcart Plus', () => {
  it('asks for the fee once in 30 days, also for two orders at the same moment', async () => {
    const product = await world.sell({ stock: 50 });
    const customer = await world.as('customer');
    await customer.put('/me/plus', { active: true });
    const answers = await Promise.all([1, 2].map(() => world.buy(customer, [[product, 1]])));
    expect(answers.map(({ data }) => data.plusCents).sort()).toEqual([0, 990]);

    world.time.now = new Date(world.time.now.getTime() + 31 * DAY);
    const again = await world.guest().post('/auth/login', {
      email: customer.user.email,
      password: 'Practice-123',
    });
    customer.jar.cookie = again.setCookie.split(';')[0];
    expect((await world.buy(customer, [[product, 1]])).data.plusCents).toBe(990);
  });

  it('moves the fee to the next order when the first one is cancelled', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    await customer.put('/me/plus', { active: true });
    const { data: first } = await world.buy(customer, [[product, 1]]);
    await customer.post(`/orders/${first.id}/cancel`);
    expect((await world.buy(customer, [[product, 1]])).data.plusCents).toBe(990);
  });
});

describe('R13 the money of the farmers', () => {
  async function sold(farmCents, quantity = 1) {
    const farmer = await world.farmer();
    const product = await world.sell({ farmCents, stock: 50 }, farmer);
    const { data: order } = await world.buy(await world.as('customer'), [[product, quantity]]);
    return { farmer, order, admin: await world.as('admin') };
  }

  it('is earned at the door, not before, and is the price that the farmer asked', async () => {
    const { farmer, order } = await sold(450, 2);
    expect((await farmer.get('/farm/earnings')).data).toMatchObject({ comingCents: 900, unpaidCents: 0 });
    await deliver(order);
    expect((await farmer.get('/farm/earnings')).data).toMatchObject({ comingCents: 0, unpaidCents: 900 });
  });

  it('is paid once, also when two admins press the button', async () => {
    const { farmer, order, admin } = await sold(450, 2);
    await deliver(order);
    const pay = () => admin.post(`/admin/payouts/${farmer.user.id}`, { expectedCents: 900 });
    const answers = await Promise.all([pay(), pay()]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await farmer.get('/farm/earnings')).data).toMatchObject({ unpaidCents: 0, paidCents: 900 });
  });

  it.each([
    [1_000_00, 0],
    [1_100_00, 5_00],
  ])('adds the bonus only above $1,000: %i cents earned', async (cents, bonusCents) => {
    const { farmer, order, admin } = await sold(cents / 10, 10);
    await deliver(order);
    const [{ payCents: expectedCents }] = (await admin.get('/admin/payouts')).data;
    const { data } = await admin.post(`/admin/payouts/${farmer.user.id}`, { expectedCents });
    expect(data).toMatchObject({ bonusCents, cents: cents + bonusCents });
  });

  it('never counts a sale as paid that came after the admin looked', async () => {
    const { farmer, order, admin } = await sold(450, 2);
    await deliver(order);
    const [{ payCents: expectedCents }] = (await admin.get('/admin/payouts')).data;
    const [product] = (await farmer.get('/farm/products')).data;
    await deliver((await world.buy(await world.as('customer'), [[product, 1]])).data);
    const { status, error } = await admin.post(`/admin/payouts/${farmer.user.id}`, { expectedCents });
    expect([status, error.code]).toEqual([409, 'PAYOUT_CHANGED']);
    expect((await farmer.get('/farm/earnings')).data).toMatchObject({ unpaidCents: 1350, paidCents: 0 });
  });

  it('shows a farmer only the own money', async () => {
    const { farmer, order } = await sold(450);
    await deliver(order);
    expect((await (await world.farmer()).get('/farm/earnings')).data.sales).toEqual([]);
    expect((await farmer.get('/farm/earnings')).data.sales).toHaveLength(1);
  });
});
