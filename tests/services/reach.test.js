import { beforeEach, describe, expect, it } from 'vitest';
import { storeOrderView } from '../../src/http/views.js';
import { COAST, PAGE, idOf, refusal, useShop } from '../support/shop.js';

const shop = useShop();
const NOT_THERE = ['NOT_FOUND'];
const world = {};

/** Everything lies and happens in Brisbane, and the store on the coast asks for it. */
beforeEach(async () => {
  const coast = await shop.warehouse(COAST);
  const product = await shop.sell({ stock: 50 });
  const customer = await shop.as('customer');
  const buy = () => shop.buy(customer, [[product, 1]]);
  const planned = await buy();
  await shop.advance(planned, 'processing');
  Object.assign(world, {
    ...{ coast, product, order: await buy() },
    vehicle: await shop.addVehicle(),
    ...(await shop.planRun([planned])),
    owner: await shop.as('store'),
    stranger: await shop.as('store', { warehouseId: coast._id }),
  });
});

describe('R3 a store sees only itself', () => {
  it('in every list, also when it asks for another store', async () => {
    const { orders, runs, vehicles, shelves, transfers, warehouses } = shop.services;
    const query = { ...PAGE, warehouseId: idOf(shop.home) };
    const lists = (user) => [
      orders.listAll(user, query),
      runs.list(user, query),
      vehicles.list(user, query),
      shelves.listFor(user, query),
    ];
    for (const { total } of await Promise.all(lists(world.owner))) expect(total).toBeGreaterThan(0);
    for (const { total } of await Promise.all(lists(world.stranger))) expect(total).toBe(0);
    expect((await transfers.listFor(world.stranger, query)).total).toBe(0);
    expect((await warehouses.watchAll(world.stranger)).map(({ name }) => name)).toEqual(['Gold Coast']);
  });

  it('and changes nothing of another one', async () => {
    const { orders, runs, vehicles, shelves, transfers } = shop.services;
    const { stranger, order, run, vehicle, product, coast } = world;
    const counted = { warehouseId: idOf(shop.home), change: 1, reason: 'Counted' };
    const items = shop.linesOf([[product, 1]]);
    for (const work of [
      orders.getAny(stranger, idOf(order)),
      orders.changeStatus(stranger, idOf(order), { status: 'processing' }),
      runs.get(stranger, idOf(run)),
      runs.remove(stranger, idOf(run)),
      vehicles.edit(stranger, idOf(vehicle), { model: 'Carry' }),
      vehicles.remove(stranger, idOf(vehicle)),
      shelves.correct(stranger, idOf(product), counted),
      transfers.plan(stranger, { fromId: idOf(shop.home), toId: idOf(coast), items }),
    ]) {
      expect(await refusal(work)).toEqual(NOT_THERE);
    }
    expect(await shop.stockOf(product)).toBe(48);
    expect((await shop.orderNow(order)).status).toBe('pending');
  });

  it('sends and takes back only what is its own, and counts only what comes to it', async () => {
    const { transfers } = shop.services;
    const { owner, stranger, product, coast } = world;
    const items = shop.linesOf([[product, 5]]);
    const ids = { fromId: idOf(shop.home), toId: idOf(coast) };
    const moved = idOf(await transfers.plan(owner, { ...ids, items }));
    expect(await refusal(transfers.send(stranger, moved))).toEqual(NOT_THERE);
    expect(await refusal(transfers.cancel(stranger, moved))).toEqual(NOT_THERE);
    await transfers.send(owner, moved);
    expect(await refusal(transfers.receive(owner, moved, { items }))).toEqual(NOT_THERE);
    expect((await transfers.receive(stranger, moved, { items })).status).toBe('received');
  });

  it('and is refused when it has no building, such as an account from a mistake', async () => {
    const nobody = await shop.as('store', { warehouseId: null });
    await expect(async () => shop.services.orders.listAll(nobody, PAGE)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('R11 what a store learns about a customer', () => {
  it('is the door, and not the email', async () => {
    const found = await shop.services.orders.getAny(world.owner, idOf(world.order));
    expect(storeOrderView(found, world.owner)).toMatchObject({
      customer: { email: null },
      address: { line1: '24 Example Street' },
    });
    expect(storeOrderView(found, { role: 'admin' }).customer.email).toContain('@');
  });
});

describe('R19 a store that is switched off', () => {
  it('takes no new orders, and opens again with its owner', async () => {
    const { users, warehouses } = shop.services;
    const [admin, { stranger }] = [await shop.as('admin'), world];
    const isOpen = async () => (await warehouses.listOpen()).some(({ name }) => name === 'Gold Coast');
    await users.edit(admin, idOf(stranger), { active: false });
    expect(await isOpen()).toBe(false);
    await users.edit(admin, idOf(stranger), { active: true });
    expect(await isOpen()).toBe(true);
  });
});
