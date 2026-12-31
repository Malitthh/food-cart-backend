import { describe, expect, it } from 'vitest';
import { createAsk } from '../support/answers.js';
import { UNKNOWN_ID, addressInput } from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { idOf, useShop } from '../support/shop.js';

const shop = useShop();
const HOME = { city: 'New Farm', postalCode: '4005' };

/** A product that somebody bought before it had a photo, and everything that can happen to its photo. */
async function start() {
  const [farmer, customer, employee] = [
    await shop.farmer(),
    await shop.as('customer'),
    await shop.as('employee'),
  ];
  const product = await shop.sell({ food: 'salmon', packAmount: 1000 }, farmer);
  const order = await shop.buy(customer, [[product, 1]]);
  const { ask } = createAsk(shop);
  const { photos, productPhotos } = shop.services;
  const upload = async () =>
    idOf((await productPhotos.addOwn(farmer, idOf(product), await jpeg(600, 600))).newPhoto);
  const approved = async () => {
    const id = await upload();
    await photos.approve(id);
    return id;
  };
  const lineIn = async (name, user, sent) => (await ask(name, user, sent)).body.data.items[0];
  /** The photo in the old order. It must be one that a stranger can open. */
  const inOrder = async () => {
    const { photoId, image } = await lineIn('get /orders/{id}', customer, { id: idOf(order) });
    expect(image).toBe('banana');
    if (photoId) expect((await photos.read(photoId, null)).open).toBe(true);
    return photoId;
  };
  return {
    ...{ farmer, customer, employee, product, order, ask, upload, approved, lineIn, inOrder },
    photos,
  };
}

describe('R6 the photo in a line of an order', () => {
  it('is the approved one in every answer with lines, and never the one that waits', async () => {
    const { customer, employee, product, order, ask, upload, approved, lineIn } = await start();
    const id = idOf(order);
    const items = shop.linesOf([[product, 1]]);
    const meals = [{ recipeId: 'baked-salmon', people: 2, portion: 'normal' }];
    const body = { items, address: addressInput(), delivery: await shop.openTime() };
    const readAll = async (key) => {
      const lists = [await ask('get /orders', customer), await ask('get /staff/orders', employee)];
      const { product: found } = await lineIn('post /menus/basket', null, { body: { meals } });
      return [
        await lineIn('post /orders/quote', null, { body: { items, to: HOME } }),
        await lineIn('post /orders', customer, { key, body }),
        await lineIn('get /orders/{id}', customer, { id }),
        await lineIn('get /staff/orders/{id}', employee, { id }),
        ...lists.flatMap(({ body: { data } }) => data.map((row) => row.items[0])),
        found,
      ].map(({ photoId }) => photoId);
    };
    await upload();
    expect(new Set(await readAll('first-order'))).toEqual(new Set([null]));
    const photo = await approved();
    await upload();
    expect(new Set(await readAll('second-order'))).toEqual(new Set([photo]));
    const next = { id, body: { status: 'processing' } };
    expect((await lineIn('post /staff/orders/{id}/status', employee, next)).photoId).toBe(photo);
    const other = idOf(await shop.buy(customer, [[product, 1]]));
    expect((await lineIn('post /orders/{id}/cancel', customer, { id: other })).photoId).toBe(photo);
  });

  it('follows the product: replaced, refused or deleted, an old order never points to a lost photo', async () => {
    const { farmer, approved, inOrder, photos } = await start();
    const first = await approved();
    expect(await inOrder()).toBe(first);
    const second = await approved();
    expect(await inOrder()).toBe(second);
    await photos.reject(second, 'Shows a person');
    expect(await inOrder()).toBeNull();
    const third = await approved();
    expect(await inOrder()).toBe(third);
    await photos.remove(farmer, third);
    expect(await inOrder()).toBeNull();
  });

  it('is hidden with the farm, and with a product that is not for sale or gone', async () => {
    const { farmer, product, approved, inOrder } = await start();
    const { users, products } = shop.services;
    const [admin, photo] = [await shop.as('admin'), await approved()];
    const id = idOf(product);
    await users.edit(admin, idOf(farmer), { active: false });
    expect(await inOrder()).toBeNull();
    await users.edit(admin, idOf(farmer), { active: true });
    expect(await inOrder()).toBe(photo);
    await products.reject(id, 'Out of season');
    expect(await inOrder()).toBeNull();
    await products.approve(id);
    expect(await inOrder()).toBe(photo);
    await shop.store.orders.update({}, { $set: { 'items.0.productId': UNKNOWN_ID } });
    expect(await inOrder()).toBeNull();
  });

  it('is not saved with the order', async () => {
    const { customer, product, approved } = await start();
    await approved();
    await shop.buy(customer, [[product, 1]]);
    for (const { items } of await shop.store.orders.find()) expect(items[0]).not.toHaveProperty('photoId');
  });
});
