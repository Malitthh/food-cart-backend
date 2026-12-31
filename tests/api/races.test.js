import { describe, expect, it } from 'vitest';
import { PASSWORD } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

/** Reads outside a transaction take a moment here, as on a real server. That opens the gap between two people. */
describe('R1 two things at the same moment, on a slow database', () => {
  const later =
    (method) =>
    async (...args) => {
      const answer = await method(...args);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return answer;
    };
  const world = useWorld({
    breakStore: (store) => ({
      ...store,
      deliverySlots: { ...store.deliverySlots, findOne: later(store.deliverySlots.findOne) },
      warehouses: { ...store.warehouses, count: later(store.warehouses.count) },
    }),
  });

  it('gives a closed account no order from a checkout that was already running', async () => {
    const product = await world.sell();
    const customer = await world.as('customer');
    const delivery = await world.openTime();
    const [bought, closed] = await Promise.all([
      world.buy(customer, [[product, 1]], { delivery }),
      new Promise((resolve) => setTimeout(resolve, 40)).then(() =>
        customer.post('/me/close', { password: PASSWORD }),
      ),
    ]);
    expect([bought.status, closed.status]).toEqual([401, 204]);
    expect(await world.store.orders.count()).toBe(0);
    expect(await world.stockOf(product)).toBe(20);
  });

  it('keeps one warehouse open when two admins close the last two', async () => {
    const coast = await world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
    const admin = await world.as('admin');
    const close = ({ id }) => admin.patch(`/admin/warehouses/${id}`, { active: false });
    const answers = await Promise.all([close(coast), close(world.home)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
  });
});
