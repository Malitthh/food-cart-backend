import { describe, expect, it } from 'vitest';
import { MAX_BYTES } from '../../src/rules/photos.js';
import { productInput } from '../support/data.js';
import { jpeg, lookInside, noise, phonePhoto } from '../support/pictures.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const square = () => jpeg(600, 600);

/** A product of a farmer that customers can buy. */
async function start() {
  const [farmer, employee] = [await world.farmer(), await world.as('employee')];
  const { id } = await world.sell({ stock: 0 }, farmer);
  const path = `/farm/products/${id}`;
  const upload = async () => (await farmer.upload(`${path}/photo`, await square())).data.newPhoto.id;
  const decide = (photo, name, body) => employee.post(`/staff/photos/${photo}/${name}`, body);
  const shown = async () => (await world.guest().get(`/products/${id}`)).data?.photoId;
  const opens = async (photo) => (await world.guest().get(`/photos/${photo}`)).status === 200;
  return { farmer, employee, id, path, upload, decide, shown, opens };
}
const files = () => world.store.photoFiles.count();

describe('R15 the photo of a product', () => {
  it('comes out as a square of 1000 pixels, without the notes of the phone', async () => {
    const { farmer, path } = await start();
    const { status, data } = await farmer.upload(`${path}/photo`, await phonePhoto(600, 600));
    expect([status, data.newPhoto.status, data.photoId]).toEqual([201, 'draft', null]);
    const inside = await lookInside((await farmer.get(`/photos/${data.newPhoto.id}`)).body);
    expect(inside).toMatchObject({ format: 'webp', width: 1000, height: 1000 });
    expect([inside.exif, inside.orientation]).toEqual([undefined, undefined]);
  });

  it.each([
    ['599 pixels', 599, 599, 'at least 600 x 600'],
    ['no square', 700, 699, 'square'],
  ])('is refused with %s', async (_name, width, height, words) => {
    const { farmer, path } = await start();
    const { status, error } = await farmer.upload(`${path}/photo`, await jpeg(width, height));
    expect([status, error.fields.photo]).toEqual([400, expect.stringContaining(words)]);
    expect(await files()).toBe(0);
  });

  it('can never need more than 400 kB, also when it is nothing but noise', async () => {
    const { farmer, path } = await start();
    const sent = await noise(1000).jpeg({ quality: 60 }).toBuffer();
    const { data } = await farmer.upload(`${path}/photo`, sent);
    const { body } = await farmer.get(`/photos/${data.newPhoto.id}`);
    expect(body.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(await lookInside(body)).toMatchObject({ width: 1000, height: 1000 });
  });
});

describe('R6 a new photo of a product that is for sale', () => {
  it('waits, while the shop keeps the old one', async () => {
    const { employee, id, path, farmer, upload, decide, shown, opens } = await start();
    const first = await upload();
    expect([await shown(), await opens(first)]).toEqual([null, false]);
    const [waiting] = (await employee.get('/staff/photos?status=draft')).data;
    expect(waiting).toMatchObject({
      id: first,
      product: { id, name: 'Cavendish Banana', status: 'approved' },
    });
    await decide(first, 'approve');
    expect([await shown(), await opens(first)]).toEqual([first, true]);

    const second = await upload();
    expect([await shown(), await opens(first), await opens(second)]).toEqual([first, true, false]);
    await decide(second, 'approve');
    expect([await shown(), await opens(first), await opens(second)]).toEqual([second, false, true]);
    expect((await farmer.get(path)).data).toMatchObject({ photoId: second, newPhoto: null });
    expect(await files()).toBe(1);
  });

  it('is refused with a reason, and the old one stays', async () => {
    const { farmer, path, upload, decide, shown } = await start();
    const first = await upload();
    await decide(first, 'approve');
    const second = await upload();
    await decide(second, 'reject', { reason: 'Too dark' });
    expect(await shown()).toBe(first);
    const { data } = await farmer.get(path);
    expect(data.newPhoto).toMatchObject({ id: second, status: 'rejected', rejectionReason: 'Too dark' });
  });

  it('can be taken down later, and the picture from the list comes back', async () => {
    const { farmer, path, upload, decide, shown, opens } = await start();
    const photo = await upload();
    await decide(photo, 'approve');
    await decide(photo, 'reject', { reason: 'Shows a person' });
    expect([await shown(), await opens(photo)]).toEqual([null, false]);
    expect((await farmer.get(path)).data).toMatchObject({ image: 'banana', newPhoto: { id: photo } });
  });

  it('takes the place of one that waits, also when two arrive at once', async () => {
    const { upload } = await start();
    await Promise.all([upload(), upload()]);
    await upload();
    expect([await world.store.photos.count(), await files()]).toEqual([1, 1]);
  });

  it('is in the answer, also when the next one takes its place before the answer is ready', async () => {
    const { farmer, path, upload } = await start();
    const { store } = world;
    const { transaction } = store;
    let second;
    store.transaction = async (work) => {
      const saved = await transaction(work);
      store.transaction = transaction;
      second = await upload();
      return saved;
    };
    const first = await upload();
    expect(first).not.toBe(second);
    expect((await farmer.get(path)).data.newPhoto.id).toBe(second);
  });

  it('brings a refused product back to staff', async () => {
    const { farmer, employee, id, path, upload } = await start();
    await employee.post(`/staff/products/${id}/reject`, { reason: 'We need a photo' });
    await upload();
    expect((await farmer.get(path)).data).toMatchObject({ status: 'draft', rejectionReason: '' });
  });
});

describe('R6 the photo of a product hides and goes with it', () => {
  it('is hidden while the product is not approved', async () => {
    const { farmer, path, upload, decide, opens } = await start();
    const photo = await upload();
    await decide(photo, 'approve');
    await farmer.patch(path, { farmCents: 9_00 });
    expect(await opens(photo)).toBe(false);
    expect((await farmer.get(`/photos/${photo}`)).status).toBe(200);
  });

  it('is hidden with the farm, and the product shows the picture from the list', async () => {
    const { farmer, upload, decide, shown, opens } = await start();
    const admin = await world.as('admin');
    const photo = await upload();
    await decide(photo, 'approve');
    const turn = (active) => admin.patch(`/admin/users/${farmer.user.id}`, { active });
    await turn(false);
    expect([await shown(), await opens(photo)]).toEqual([null, false]);
    await turn(true);
    expect([await shown(), await opens(photo)]).toEqual([photo, true]);
  });

  it('is deleted with the product, and by its farmer', async () => {
    const { farmer, employee, id, path, upload, decide, shown } = await start();
    const first = await upload();
    await decide(first, 'approve');
    expect((await farmer.delete(`/farm/photos/${first}`)).status).toBe(204);
    expect([await shown(), await files()]).toEqual([null, 0]);
    await decide(await upload(), 'approve');
    await upload();
    expect(await files()).toBe(2);
    await employee.post(`/staff/products/${id}/reject`, { reason: 'Out of season' });
    expect((await farmer.delete(path)).status).toBe(204);
    expect([await world.store.photos.count(), await files()]).toEqual([0, 0]);
  });

  it('is not a photo of the farm page', async () => {
    const { farmer, upload, decide } = await start();
    const photo = await upload();
    await decide(photo, 'approve');
    expect((await world.guest().get(`/farms/${farmer.user.id}`)).data).toMatchObject({
      cover: null,
      photos: [],
    });
    expect((await farmer.patch(`/farm/photos/${photo}`, { caption: 'Fresh' })).status).toBe(404);
  });

  it('leaves no broken picture in an old order', async () => {
    const { id, upload, decide } = await start();
    await decide(await upload(), 'approve');
    await world.count({ id }, 5);
    const { data } = await world.buy(await world.as('customer'), [[{ id }, 1]]);
    expect(data.items[0]).toMatchObject({ image: 'banana' });
    expect(data.items[0]).not.toHaveProperty('photoId');
  });
});

describe('R16 the photo of an offer', () => {
  const propose = async () => {
    const [farmer, employee] = [await world.farmer(), await world.as('employee')];
    const body = { farmId: farmer.user.id, ...productInput() };
    const { data } = await employee.post('/staff/products', body);
    return { farmer, employee, id: data.id, path: `/staff/products/${data.id}` };
  };

  it('is part of what the farmer says yes to', async () => {
    const { farmer, employee, id, path } = await propose();
    const { data } = await employee.upload(`${path}/photo`, await square());
    expect(data).toMatchObject({ status: 'offered', newPhoto: null, offer: { version: 2 } });
    expect((await world.guest().get(`/photos/${data.photoId}`)).status).toBe(404);
    expect((await farmer.get(`/photos/${data.photoId}`)).status).toBe(200);
    expect((await farmer.post(`/farm/products/${id}/accept`, { version: 1 })).status).toBe(409);
    await farmer.post(`/farm/products/${id}/accept`, { version: 2 });
    expect((await world.guest().get(`/products/${id}`)).data.photoId).toBe(data.photoId);
    expect((await world.guest().get(`/photos/${data.photoId}`)).status).toBe(200);
  });

  it('belongs to staff before the yes and to the farmer after it', async () => {
    const { farmer, employee, id, path } = await propose();
    const { photoId } = (await employee.upload(`${path}/photo`, await square())).data;
    const add = async (who, to) => (await who.upload(`${to}/photo`, await square())).status;
    expect(await add(farmer, `/farm/products/${id}`)).toBe(409);
    expect((await farmer.delete(`/farm/photos/${photoId}`)).status).toBe(409);
    expect((await employee.post(`/staff/photos/${photoId}/reject`, { reason: 'Too dark' })).status).toBe(409);
    await farmer.post(`/farm/products/${id}/accept`, { version: 2 });
    expect(await add(employee, path)).toBe(409);
    expect((await employee.delete(`${path}/photo`)).status).toBe(409);
    expect(await add(farmer, `/farm/products/${id}`)).toBe(201);
    expect(await add(await world.farmer(), `/farm/products/${id}`)).toBe(404);
  });

  it('goes when staff take it off, or take the offer back', async () => {
    const { employee, path } = await propose();
    await employee.upload(`${path}/photo`, await square());
    expect((await employee.delete(`${path}/photo`)).data).toMatchObject({
      photoId: null,
      offer: { version: 3 },
    });
    expect((await employee.delete(`${path}/photo`)).status).toBe(404);
    await employee.upload(`${path}/photo`, await square());
    await employee.delete(path);
    expect([await world.store.photos.count(), await files()]).toEqual([0, 0]);
  });
});
