import { describe, expect, it } from 'vitest';
import { warehouseInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const coast = () => world.warehouse({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' });
const items = (product, quantity) => [{ productId: product.id, quantity }];

describe('R12 staff move stock', () => {
  async function planned(quantity = 6) {
    const product = await world.sell({ stock: 10 });
    const to = await coast();
    const employee = await world.as('employee');
    const body = { fromId: world.home.id, toId: to.id, items: items(product, quantity) };
    const answer = await employee.post('/staff/transfers', body);
    return { product, to, employee, answer, path: `/staff/transfers/${answer.data?.id}` };
  }

  it('takes it from the shelf at once, so nobody sells it while the truck is loaded', async () => {
    const { product, to, answer } = await planned();
    expect(answer.status).toBe(201);
    expect([await world.shelfOf(product), await world.shelfOf(product, to)]).toEqual([4, 0]);
  });

  it('puts it back when the transfer is cancelled, but not once the truck has left', async () => {
    const first = await planned();
    expect((await first.employee.post(`${first.path}/cancel`)).status).toBe(200);
    expect(await world.shelfOf(first.product)).toBe(10);

    const body = { fromId: world.home.id, toId: first.to.id, items: items(first.product, 6) };
    const { data: second } = await first.employee.post('/staff/transfers', body);
    await first.employee.post(`/staff/transfers/${second.id}/send`);
    expect((await first.employee.post(`/staff/transfers/${second.id}/cancel`)).status).toBe(409);
  });

  it('writes down what got lost on the way', async () => {
    const { product, to, employee, path, answer } = await planned();
    await employee.post(`${path}/send`);
    await employee.post(`${path}/receive`, { items: items(product, 5) });
    expect(await world.shelfOf(product, to)).toBe(5);
    expect(await world.store.stockChanges.findOne({ warehouseId: to.id })).toMatchObject({
      change: -1,
      reason: `${answer.data.number}: 5 of 6 arrived`,
      stockAfter: 5,
    });
  });

  it('wants every product counted, also the one that did not arrive', async () => {
    const { product, to, employee, path } = await planned();
    const other = await world.sell({ name: 'Other' });
    await employee.post(`${path}/send`);
    for (const wrong of [items(other, 6), [...items(product, 6), ...items(other, 1)]]) {
      const { status, error } = await employee.post(`${path}/receive`, { items: wrong });
      expect([status, Object.keys(error.fields)]).toEqual([400, ['items']]);
    }
    expect((await employee.post(`${path}/receive`, { items: items(product, 0) })).status).toBe(200);
    expect(await world.shelfOf(product, to)).toBe(0);
  });

  it('refuses more than there is, and a trip to the same building', async () => {
    const { answer, employee, product } = await planned(11);
    expect(answer.status).toBe(409);
    const same = { fromId: world.home.id, toId: world.home.id, items: items(product, 1) };
    expect((await employee.post('/staff/transfers', same)).error.fields).toHaveProperty('toId');
    expect(await world.shelfOf(product)).toBe(10);
  });
});

describe('R12 watching the shelves', () => {
  it('shows staff what is low, what is empty and what is coming', async () => {
    const farmer = await world.farmer();
    const low = await world.sell({ name: 'Low', stock: 3 }, farmer);
    const empty = await world.sell({ name: 'Empty', stock: 1 }, farmer);
    await world.sell({ name: 'Full', stock: 50 }, farmer);
    await world.count(empty, -1);
    await farmer.post('/farm/deliveries', {
      warehouseId: world.home.id,
      day: '2026-05-02',
      items: items(empty, 20),
    });
    const employee = await world.as('employee');
    const names = async (query) =>
      (await employee.get(`/staff/stock?${query}`)).data.map(({ product, coming }) => [product.name, coming]);

    expect(await names('state=low')).toEqual([
      ['Empty', 20],
      ['Low', 0],
    ]);
    expect(await names('state=empty')).toEqual([['Empty', 20]]);
    expect(await names('q=low')).toEqual([[low.name, 0]]);
    expect((await employee.get('/staff/warehouses')).data).toMatchObject([
      { products: 3, units: 53, low: 2, empty: 1, coming: 1 },
    ]);
  });

  it('shows a farmer only the own shelves and deliveries', async () => {
    const farmer = await world.farmer();
    const product = await world.sell({ stock: 3 }, farmer);
    const body = { warehouseId: world.home.id, day: '2026-05-02', items: items(product, 20) };
    const { data: delivery } = await farmer.post('/farm/deliveries', body);
    const other = await world.farmer();

    expect((await other.get('/farm/stock')).data).toEqual([]);
    expect((await other.get('/farm/deliveries')).data).toEqual([]);
    expect((await other.post(`/farm/deliveries/${delivery.id}/cancel`)).status).toBe(404);
    expect((await farmer.get('/farm/stock')).data).toHaveLength(1);
    expect((await farmer.post(`/farm/deliveries/${delivery.id}/cancel`)).status).toBe(200);
  });
});

describe('R12 opening and closing a warehouse', () => {
  it('sends customers to the nearest open one', async () => {
    const admin = await world.as('admin');
    const created = await admin.post(
      '/admin/warehouses',
      warehouseInput({ name: 'Gold Coast', town: 'Southport', postalCode: '4215' }),
    );
    const nearest = async (query) =>
      (await world.guest().get(`/warehouses/nearest?${query}`)).data.warehouse.name;
    const SOUTHPORT = 'city=Southport&postalCode=4215';
    expect([created.status, await nearest(SOUTHPORT)]).toEqual([201, 'Gold Coast']);

    await admin.patch(`/admin/warehouses/${created.data.id}`, { active: false });

    expect(await nearest(SOUTHPORT)).toBe('Brisbane');
    const body = { warehouseId: created.data.id, day: '2026-05-02' };
    const farmer = await world.farmer();
    const product = await world.sell({}, farmer);
    const late = await farmer.post('/farm/deliveries', { ...body, items: items(product, 1) });
    expect(late.status).toBe(409);
  });

  it('can be renamed, and the shop shows the new name', async () => {
    const admin = await world.as('admin');
    await admin.patch(`/admin/warehouses/${world.home.id}`, { name: 'Brisbane North' });
    expect((await world.guest().get('/warehouses')).data).toMatchObject([{ name: 'Brisbane North' }]);
    expect((await admin.patch('/admin/warehouses/65a000000000000000000000', { name: 'Gone' })).status).toBe(
      404,
    );
  });

  it('keeps the last one open, and gives each its own name', async () => {
    const admin = await world.as('admin');
    const closing = await admin.patch(`/admin/warehouses/${world.home.id}`, { active: false });
    expect(closing.error.fields).toEqual({ active: 'This is the last open warehouse' });
    expect((await admin.post('/admin/warehouses', warehouseInput())).status).toBe(409);
  });
});
