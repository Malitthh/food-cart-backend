import { describe, expect, it } from 'vitest';
import { PASSWORD, UNKNOWN_ID, farmInput, productInput } from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const idsOf = (rows) => rows.map(({ id }) => id);

/** A farm that is in the shop, because it sells something. */
async function openFarm() {
  const farmer = await world.farmer();
  const product = await world.sell({}, farmer);
  const page = async () => (await world.guest().get(`/farms/${farmer.user.id}`)).data;
  const inList = async () => (await world.guest().get('/farms')).data.find(({ id }) => id === farmer.user.id);
  return { farmer, product, page, inList };
}

async function addPhotos(farmer, count) {
  const picture = await jpeg();
  const added = [];
  for (let done = 0; done < count; done += 1) {
    added.push((await farmer.upload('/farm/photos', picture)).data);
  }
  return added;
}

const approve = async (...photos) => {
  const employee = await world.as('employee');
  for (const { id } of photos) await employee.post(`/staff/photos/${id}/approve`);
};

describe('R6 a photo is public only after somebody looked at it', () => {
  it('waits, unseen by everybody but its farmer and staff', async () => {
    const { farmer, page, inList } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    const see = async (person) => {
      const { status, headers, error } = await person.get(`/photos/${photo.id}`);
      return [status, headers.get('cache-control'), error?.message];
    };
    const hidden = [404, 'no-store', 'The photo was not found.'];
    for (const role of ['customer', 'restaurant', 'driver']) {
      expect(await see(await world.as(role))).toEqual(hidden);
    }
    expect(await see(world.guest())).toEqual(hidden);
    expect(await see(await world.farmer())).toEqual(hidden);
    // The same words as for an id that never existed, so nobody learns that this one does.
    expect((await world.guest().get(`/photos/${UNKNOWN_ID}`)).error.message).toBe(hidden[2]);

    for (const person of [farmer, await world.as('employee'), await world.as('admin')]) {
      expect(await see(person)).toEqual([200, 'no-store', undefined]);
    }
    expect((await page()).photos).toEqual([]);
    expect((await inList()).cover).toBeNull();
  });

  it('is there for everybody after the yes, and gone after a later no', async () => {
    const { farmer, page, inList } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    const employee = await world.as('employee');

    const { data: approved } = await employee.post(`/staff/photos/${photo.id}/approve`);
    expect(approved).toMatchObject({ status: 'approved', farm: { id: farmer.user.id, town: 'New Farm' } });
    const { status, headers } = await world.guest().get(`/photos/${photo.id}`);
    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('image/webp');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('cache-control')).toBe('private, max-age=3600');
    const shown = { id: photo.id, caption: '', width: 64, height: 48 };
    expect([(await page()).photos, (await inList()).cover]).toEqual([[shown], shown]);

    await employee.post(`/staff/photos/${photo.id}/reject`, { reason: 'A face is in the picture' });
    expect((await world.guest().get(`/photos/${photo.id}`)).status).toBe(404);
    expect([(await page()).photos, (await inList()).cover]).toEqual([[], null]);
  });

  it('tells the farmer why it was refused, until the caption is new', async () => {
    const { farmer } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    const employee = await world.as('employee');
    const refused = { reason: 'No phone numbers, please' };
    expect((await employee.post(`/staff/photos/${photo.id}/reject`, {})).status).toBe(400);
    await employee.post(`/staff/photos/${photo.id}/reject`, refused);

    const [own] = (await farmer.get('/farm/photos')).data;
    expect(own).toMatchObject({ status: 'rejected', rejectionReason: refused.reason });
    const { data } = await farmer.patch(`/farm/photos/${photo.id}`, { caption: 'Our kitchen garden' });
    expect(data).toMatchObject({ caption: 'Our kitchen garden', status: 'draft', rejectionReason: '' });
  });

  it('refuses the same decision twice, and one about nothing', async () => {
    const { farmer } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    const employee = await world.as('employee');
    await employee.post(`/staff/photos/${photo.id}/approve`);
    const again = await employee.post(`/staff/photos/${photo.id}/approve`);
    expect([again.status, again.error.message]).toEqual([409, 'The photo is already approved.']);
    expect((await employee.post(`/staff/photos/${UNKNOWN_ID}/approve`)).status).toBe(404);
  });

  it('shows staff the ones that wait, the oldest first', async () => {
    const [first, second] = [await openFarm(), await openFarm()];
    const [done, old] = await addPhotos(first.farmer, 2);
    world.time.now = new Date(world.time.now.getTime() + 1000);
    const [young] = await addPhotos(second.farmer, 1);
    await approve(done);

    const { data, body } = await (await world.as('employee')).get('/staff/photos?status=draft');

    expect([idsOf(data), body.total]).toEqual([[old.id, young.id], 2]);
    expect(data[1].farm).toEqual({ id: second.farmer.user.id, name: 'Hillside Farm', town: 'New Farm' });
    expect((await (await world.as('admin')).get('/staff/photos')).body.total).toBe(3);
  });
});

describe('R3 photos of another farmer', () => {
  it('cannot be read, changed, moved or deleted', async () => {
    const [owner, other] = [await world.farmer(), await world.farmer()];
    const [photo] = await addPhotos(owner, 1);
    const [own] = await addPhotos(other, 1);
    const path = `/farm/photos/${photo.id}`;

    expect(idsOf((await other.get('/farm/photos')).data)).toEqual([own.id]);
    expect((await other.get(`/photos/${photo.id}`)).status).toBe(404);
    expect((await other.patch(path, { caption: 'Mine now' })).status).toBe(404);
    expect((await other.put('/farm/photos/order', { ids: [own.id, photo.id] })).status).toBe(400);
    expect((await other.put('/farm/photos/order', { ids: [photo.id] })).status).toBe(400);
    expect((await other.delete(path)).status).toBe(404);
    expect((await owner.get('/farm/photos')).data).toEqual([photo]);
    expect((await owner.get(`/photos/${photo.id}`)).status).toBe(200);
  });

  it('need a farm first, like products', async () => {
    const farmer = await world.as('farmer');
    const { status, error } = await farmer.upload('/farm/photos', await jpeg());
    expect([status, error.message]).toEqual([409, 'Tell us about your farm first.']);
  });
});

describe('R6 the farmer arranges the page', () => {
  it('puts the photos in order, and the first approved one is the cover', async () => {
    const { farmer, page, inList } = await openFarm();
    const [a, b, c] = await addPhotos(farmer, 3);
    await approve(a, b);
    expect(idsOf((await page()).photos)).toEqual([a.id, b.id]);

    const { status, data } = await farmer.put('/farm/photos/order', { ids: [c.id, b.id, a.id] });

    expect([status, idsOf(data)]).toEqual([200, [c.id, b.id, a.id]]);
    // The new first one still waits, so the next one stands in for it.
    expect(idsOf((await page()).photos)).toEqual([b.id, a.id]);
    expect((await inList()).cover.id).toBe(b.id);
    await approve(c);
    expect([(await inList()).cover.id, (await page()).cover.id]).toEqual([c.id, c.id]);

    expect((await farmer.delete(`/farm/photos/${c.id}`)).status).toBe(204);
    expect((await world.guest().get(`/photos/${c.id}`)).status).toBe(404);
    expect((await inList()).cover.id).toBe(b.id);
    const [last] = await addPhotos(farmer, 1);
    expect(idsOf((await farmer.get('/farm/photos')).data)).toEqual([b.id, a.id, last.id]);
  });

  it.each([
    ['one is missing', (ids) => ids.slice(1)],
    ['one stands there twice', ([a]) => [a, a]],
    ['one is unknown', ([a]) => [a, UNKNOWN_ID]],
    ['there is none', () => []],
  ])('refuses an order when %s', async (_name, change) => {
    const farmer = await world.farmer();
    const photos = await addPhotos(farmer, 2);
    const { status, error } = await farmer.put('/farm/photos/order', { ids: change(idsOf(photos)) });
    expect([status, Object.keys(error.fields)]).toEqual([400, ['ids']]);
    expect((await farmer.get('/farm/photos')).data).toEqual(photos);
  });

  it('writes captions of up to 120 characters, also when the photo is public', async () => {
    const { farmer, page } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    await approve(photo);
    const write = (caption) => farmer.patch(`/farm/photos/${photo.id}`, { caption });
    expect((await write('a'.repeat(120))).data.status).toBe('approved');
    expect((await write('a'.repeat(121))).status).toBe(400);
    expect((await page()).photos[0].caption).toBe('a'.repeat(120));
  });

  it('has a headline of up to 80 characters', async () => {
    const { farmer, page, inList } = await openFarm();
    const save = (headline) => farmer.put('/farm', farmInput({ headline }));
    expect((await page()).headline).toBe('');
    expect((await save('a'.repeat(81))).status).toBe(400);
    expect((await save(`  ${'a'.repeat(80)} `)).data.headline).toBe('a'.repeat(80));
    expect([(await page()).headline, (await inList()).headline]).toEqual(['a'.repeat(80), 'a'.repeat(80)]);
    // An older page does not send it. That must not delete it.
    expect((await farmer.put('/farm', farmInput())).data.headline).toBe('a'.repeat(80));
    expect((await save('')).data.headline).toBe('');
  });

  it('shows its favourite products in the chosen order, once they are approved', async () => {
    const { farmer, product, page } = await openFarm();
    const second = await world.sell({ name: 'Red Apple' }, farmer);
    const { data: draft } = await farmer.post('/farm/products', productInput({ name: 'Green Pear' }));
    const favouriteIds = [second.id, draft.id, product.id];

    expect((await farmer.put('/farm', farmInput({ favouriteIds }))).data.favouriteIds).toEqual(favouriteIds);
    expect(idsOf((await page()).favourites)).toEqual([second.id, product.id]);
    expect(JSON.stringify(await page())).not.toContain('farmCents');

    await farmer.delete(`/farm/products/${draft.id}`);
    expect((await farmer.get('/farm')).data.favouriteIds).toEqual([second.id, product.id]);
  });

  it('refuses favourites of another farm, a fifth one and the same one twice', async () => {
    const { farmer, product } = await openFarm();
    const { product: foreign } = await openFarm();
    const more = [];
    for (const name of ['Fig', 'Plum', 'Lime', 'Leek']) more.push((await world.sell({ name }, farmer)).id);
    const save = (favouriteIds) => farmer.put('/farm', farmInput({ favouriteIds }));

    for (const wrong of [
      [foreign.id],
      [product.id, UNKNOWN_ID],
      [product.id, ...more],
      [product.id, product.id],
    ]) {
      const { status, error } = await save(wrong);
      expect([status, Object.keys(error.fields)]).toEqual([400, ['favouriteIds']]);
    }
    expect((await save(more)).status).toBe(200);
    expect((await save([])).data.favouriteIds).toEqual([]);
  });
});

const left = async () => [await world.store.photos.count(), await world.store.photoFiles.count()];

describe('R6 a farmer who is switched off', () => {
  it('is hidden with every photo, and is back as before when switched on', async () => {
    const { farmer, product, page, inList } = await openFarm();
    const { farmer: other, inList: otherInList } = await openFarm();
    const [photo, waiting] = await addPhotos(farmer, 2);
    const [otherPhoto] = await addPhotos(other, 1);
    await approve(photo, otherPhoto);
    const [admin, employee] = [await world.as('admin'), await world.as('employee')];
    const turn = (active) => admin.patch(`/admin/users/${farmer.user.id}`, { active });
    const look = async (person) => {
      const { status, headers } = await person.get(`/photos/${photo.id}`);
      return [status, headers.get('cache-control')];
    };
    const waitingIds = async () => idsOf((await employee.get('/staff/photos?status=draft')).data);
    /** What the product page and the product list say about the farm behind it. */
    const isLinked = async () => {
      const { data } = await world.guest().get(`/products/${product.id}`);
      const { data: rows } = await world.guest().get(`/products?farm=${farmer.user.id}`);
      return [data.farm.open, ...rows.map(({ farm }) => farm.open)];
    };
    const before = [await page(), await inList()];
    expect(await isLinked()).toEqual([true, true]);
    expect(await look(world.guest())).toEqual([200, 'private, max-age=3600']);
    expect(await waitingIds()).toEqual([waiting.id]);

    await turn(false);

    expect(await look(world.guest())).toEqual([404, 'no-store']);
    expect(await look(await world.as('customer'))).toEqual([404, 'no-store']);
    expect(await look(employee)).toEqual([200, 'no-store']);
    expect((await world.guest().get(`/farms/${farmer.user.id}`)).status).toBe(404);
    expect(await inList()).toBeUndefined();
    expect(await waitingIds()).toEqual([]);
    // The goods lie in our warehouses, so they stay for sale. Only the link to the page is gone.
    expect(await isLinked()).toEqual([false, false]);
    expect((await otherInList()).cover.id).toBe(otherPhoto.id);
    expect(await left()).toEqual([3, 3]);

    await turn(true);

    expect([await page(), await inList()]).toEqual(before);
    expect(await isLinked()).toEqual([true, true]);
    expect(await look(world.guest())).toEqual([200, 'private, max-age=3600']);
    expect(await waitingIds()).toEqual([waiting.id]);
    expect(await left()).toEqual([3, 3]);
  });
});

describe('R11 the end of an account', () => {
  it('deletes the photos of a farmer who became a customer', async () => {
    const farmer = await world.farmer();
    await addPhotos(farmer, 1);
    await (await world.as('admin')).patch(`/admin/users/${farmer.user.id}`, { role: 'customer' });
    expect((await farmer.post('/me/close', { password: PASSWORD })).status).toBe(204);
    expect(await left()).toEqual([0, 0]);
  });
});
