import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const names = (answer) => answer.data.map((product) => product.name);

describe('R6 only approved products are in the shop', () => {
  it('shows a product after approval, and hides it again after a price change', async () => {
    const farmer = await world.farmer();
    const employee = await world.as('employee');
    const { data: product } = await farmer.post('/farm/products', productInput());
    const inShop = async () => (await world.guest().get(`/products/${product.id}`)).status;

    expect([product.status, await inShop()]).toEqual(['draft', 404]);
    await employee.post(`/staff/products/${product.id}/approve`);
    expect(await inShop()).toBe(200);
    const { data: edited } = await farmer.patch(`/farm/products/${product.id}`, {
      farmCents: 1_000_00,
    });
    expect([edited.status, await inShop()]).toEqual(['draft', 404]);
    expect((await world.guest().get('/products')).body.total).toBe(0);
  });

  it('tells the farmer why a product was rejected, until it is edited', async () => {
    const farmer = await world.farmer();
    const employee = await world.as('employee');
    const { data: product } = await farmer.post('/farm/products', productInput());

    await employee.post(`/staff/products/${product.id}/reject`, { reason: 'The picture is wrong' });
    const { data: rejected } = await farmer.get('/farm/products?status=rejected');
    const { data: fixed } = await farmer.patch(`/farm/products/${product.id}`, { image: 'mango' });

    expect(rejected).toMatchObject([{ id: product.id, rejectionReason: 'The picture is wrong' }]);
    expect(fixed).toMatchObject({ status: 'draft', rejectionReason: '' });
  });

  it('refuses the same decision twice', async () => {
    const product = await world.sell();
    const { status, error } = await (await world.as('admin')).post(`/staff/products/${product.id}/approve`);
    expect([status, error.message]).toEqual([409, 'The product is already approved.']);
  });

  it('never shows in the shop what the farmer gets', async () => {
    const product = await world.sell({ bulk: { from: 10, farmCents: 2_00 } });
    const { data } = await world.guest().get(`/products/${product.id}`);
    expect(JSON.stringify(data)).not.toContain('farmCents');
    const [inside] = (await (await world.as('employee')).get('/staff/products')).data;
    expect([inside.farmCents, inside.bulk.farmCents]).toEqual([3_00, 2_00]);
  });

  it('names the farm behind a product', async () => {
    const product = await world.sell();
    const { data } = await world.guest().get(`/products/${product.id}`);
    const farm = { id: product.farm.id, name: 'Hillside Farm', town: 'New Farm' };
    // Before the approval the farm sold nothing, so its page was not there yet.
    expect(product.farm).toEqual({ ...farm, open: false });
    expect(data.farm).toEqual({ ...farm, open: true });
  });

  it.each([
    ['49 cents for the farmer', { farmCents: 49 }, 'farmCents'],
    ['$10,000.01 for the farmer', { farmCents: 10_000_01 }, 'farmCents'],
    ['a price as text', { farmCents: '100' }, 'farmCents'],
    ['its own shop price', { priceCents: 1_00 }, 'priceCents'],
    ['its own stock', { stock: 5 }, 'stock'],
    ['a warning above 100,000', { lowStockAt: 100_001 }, 'lowStockAt'],
    ['a name of 2 letters', { name: 'Ab' }, 'name'],
    ['a name of 61 letters', { name: 'a'.repeat(61) }, 'name'],
    ['an unknown category', { category: 'toys' }, 'category'],
    ['its own approval', { status: 'approved' }, 'status'],
  ])('refuses a product with %s', async (_name, changes, field) => {
    const farmer = await world.farmer();
    const { status, error } = await farmer.post('/farm/products', productInput(changes));
    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual([field]);
  });

  it.each([
    ['the lowest values', { farmCents: 50, lowStockAt: 0, name: 'Fig' }],
    ['the highest values', { farmCents: 10_000_00, lowStockAt: 100_000, name: 'a'.repeat(60) }],
  ])('accepts %s', async (_name, changes) => {
    const farmer = await world.farmer();
    const { status, data } = await farmer.post('/farm/products', productInput(changes));
    expect(status).toBe(201);
    expect(data).toMatchObject(changes);
  });
});

describe('R3 products of another farmer', () => {
  it('cannot be read, edited, delivered or deleted', async () => {
    const owner = await world.farmer();
    const other = await world.farmer();
    const { data: product } = await owner.post('/farm/products', productInput());
    const path = `/farm/products/${product.id}`;

    expect((await other.get('/farm/products')).data).toEqual([]);
    expect((await other.get(path)).status).toBe(404);
    expect((await owner.get(path)).data).toEqual(product);
    expect((await other.patch(path, { farmCents: 1_00 })).status).toBe(404);
    const delivery = {
      warehouseId: world.home.id,
      day: '2026-05-02',
      items: [{ productId: product.id, quantity: 5 }],
    };
    expect((await other.post('/farm/deliveries', delivery)).status).toBe(400);
    expect((await other.delete(path)).status).toBe(404);
    expect((await owner.get('/farm/products')).data).toEqual([product]);
  });
});

describe('R1 stock changes by hand', () => {
  it('never go below zero, also when two people act at once', async () => {
    const product = await world.sell({ stock: 5 });

    const answers = await Promise.all([world.count(product, -4), world.count(product, -4)]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await world.stockOf(product)).toBe(1);
  });

  it.each([
    ['0', { change: 0, reason: 'Nothing' }, 400],
    ['no reason', { change: 1 }, 400],
    ['more than fits', { change: 100_000, reason: 'Big delivery' }, 409],
    ['an unknown warehouse', { warehouseId: UNKNOWN_ID, change: 1, reason: 'Counted' }, 404],
  ])('are refused with %s', async (_name, body, expected) => {
    const product = await world.sell({ stock: 1 });
    const employee = await world.as('employee');
    const sent = { warehouseId: world.home.id, ...body };
    expect((await employee.post(`/staff/products/${product.id}/stock`, sent)).status).toBe(expected);
    expect(await world.stockOf(product)).toBe(1);
  });

  it('keep who did it, where and why', async () => {
    const product = await world.sell({ stock: 2 });
    const employee = await world.as('employee');
    const change = { warehouseId: world.home.id, change: 8, reason: 'Found behind the door' };
    await employee.post(`/staff/products/${product.id}/stock`, change);

    const [entry] = await world.store.stockChanges.find({ change: 8 });

    expect(entry).toMatchObject({ reason: 'Found behind the door', stockAfter: 10 });
    const ids = [entry.productId, entry.warehouseId, entry.by].map(String);
    expect(ids).toEqual([product.id, world.home.id, employee.user.id]);
  });
});

describe('R6 farmers clean up', () => {
  it('may delete a draft but not a product that is for sale', async () => {
    const farmer = await world.farmer();
    const employee = await world.as('employee');
    const { data: product } = await farmer.post('/farm/products', productInput());
    const path = `/farm/products/${product.id}`;

    await employee.post(`/staff/products/${product.id}/approve`);
    expect((await farmer.delete(path)).status).toBe(409);
    await employee.post(`/staff/products/${product.id}/reject`, { reason: 'Out of season' });
    expect((await farmer.delete(path)).status).toBe(204);
    expect((await farmer.delete(path)).status).toBe(404);
  });
});

describe('R6 finding a product', () => {
  const stockTheShop = async () => {
    await world.sell({ name: 'Red Apple', farmCents: 300_00, stock: 9 });
    await world.sell({ name: 'Green Apple', farmCents: 100_00, stock: 0 });
    await world.sell({ name: 'Rice (5 kg)', farmCents: 200_00, category: 'grains-flour', stock: 3 });
  };
  const shop = (query = '') => world.guest().get(`/products?${query}`);

  it('filters by text, category and stock', async () => {
    await stockTheShop();
    expect(names(await shop('q=apple'))).toEqual(['Green Apple', 'Red Apple']);
    expect(names(await shop('q=apple&inStock=true'))).toEqual(['Red Apple']);
    expect(names(await shop('category=grains-flour'))).toEqual(['Rice (5 kg)']);
  });

  it('shows the products of one farm', async () => {
    const other = await world.farmer({ name: 'Rangeview Orchard' });
    await world.sell({ name: 'Ours' });
    const theirs = await world.sell({ name: 'Theirs' }, other);
    expect(names(await shop(`farm=${theirs.farm.id}`))).toEqual(['Theirs']);
    expect(names(await shop(`farm=${UNKNOWN_ID}`))).toEqual([]);
  });

  it('searches for special letters as they are typed', async () => {
    await stockTheShop();
    expect(names(await shop(`q=${encodeURIComponent('(5')}`))).toEqual(['Rice (5 kg)']);
    expect(names(await shop(`q=${encodeURIComponent('.*')}`))).toEqual([]);
  });

  it('sorts by name, price and popularity', async () => {
    await stockTheShop();
    const [rice] = (await shop('q=rice')).data;
    await world.buy(await world.as('customer'), [[rice, 2]]);

    expect(names(await shop())).toEqual(['Green Apple', 'Red Apple', 'Rice (5 kg)']);
    expect(names(await shop('sort=price'))).toEqual(['Green Apple', 'Rice (5 kg)', 'Red Apple']);
    expect(names(await shop('sort=-price'))).toEqual(['Red Apple', 'Rice (5 kg)', 'Green Apple']);
    expect(names(await shop('sort=popular'))[0]).toBe('Rice (5 kg)');
  });

  it('splits the list into pages without losing or repeating a product', async () => {
    for (let count = 0; count < 5; count += 1) await world.sell({ name: 'Same Name' });
    const pages = await Promise.all([1, 2, 3, 4].map((page) => shop(`pageSize=2&page=${page}`)));

    expect(pages.map((page) => page.data.length)).toEqual([2, 2, 1, 0]);
    expect(new Set(pages.flatMap((page) => page.data.map((product) => product.id))).size).toBe(5);
    expect(pages[1].body).toMatchObject({ page: 2, pageSize: 2, total: 5 });
  });

  it.each([
    'pageSize=49',
    'pageSize=0',
    'page=0',
    'page=x',
    'sort=cost',
    'inStock=yes',
    'q[$ne]=x',
    'color=red',
  ])('refuses ?%s', async (query) => {
    expect((await shop(query)).status).toBe(400);
  });

  it.each(['not-an-id', UNKNOWN_ID, '%7B%22$gt%22:%22%22%7D'])('answers 404 for the id %s', async (id) => {
    expect((await world.guest().get(`/products/${id}`)).status).toBe(404);
  });

  it('shows staff what runs low, and follows the farmer who changes the limit', async () => {
    const farmer = await world.farmer();
    await world.sell({ name: 'At the limit', stock: 5, lowStockAt: 5 }, farmer);
    const other = await world.sell({ name: 'Above the limit', stock: 6, lowStockAt: 5 }, farmer);
    const employee = await world.as('employee');
    const low = async () =>
      (await employee.get('/staff/stock?state=low')).data.map(({ product }) => product.name);

    expect(await low()).toEqual(['At the limit']);
    expect((await employee.get('/staff/summary')).data).toMatchObject({ lowStock: 1, waitingForApproval: 0 });

    await farmer.patch(`/farm/products/${other.id}`, { lowStockAt: 6 });
    expect(await low()).toEqual(['At the limit', 'Above the limit']);
  });
});
