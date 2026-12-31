import { describe, expect, it } from 'vitest';
import { farmPageView } from '../../src/http/farm-views.js';
import * as input from '../../src/schemas/input.js';
import { UNKNOWN_ID, farmInput } from '../support/data.js';
import { jpeg } from '../support/pictures.js';
import { PAGE, idOf, refusal, useShop } from '../support/shop.js';

const shop = useShop();
const photos = () => shop.services.photos;
const farms = () => shop.services.farms;
const save = async (farmer, changes) => farms().save(farmer, input.farm.parse(farmInput(changes)));

/** A farm that is in the shop, because it sells something. */
async function openFarm() {
  const farmer = await shop.farmer();
  const product = await shop.sell({}, farmer);
  const page = async () => farmPageView(await farms().getFromShop(idOf(farmer)));
  return { farmer, product, page };
}
async function addPhotos(farmer, count) {
  const picture = await jpeg();
  const added = [];
  while (added.length < count) added.push(await photos().add(farmer, picture));
  return added;
}
const idsOf = (rows) => rows.map((row) => row.id ?? idOf(row));
/** Who may open this photo: "no", "only this one", or "everybody", whose browser may keep it. */
async function look(photo, reader) {
  const { open } = await photos()
    .read(idOf(photo), reader)
    .catch(({ code }) => ({ open: code }));
  return { NOT_FOUND: 'no', false: 'only this one', true: 'everybody' }[open];
}

describe('R6 a photo is public only after somebody looked at it', () => {
  it('waits, unseen by everybody but its farmer and staff', async () => {
    const { farmer, page } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    const strangers = [null, await shop.farmer()];
    for (const role of ['customer', 'restaurant', 'driver']) strangers.push(await shop.as(role));
    for (const person of strangers) expect(await look(photo, person)).toBe('no');
    for (const person of [farmer, await shop.as('employee'), await shop.as('admin')]) {
      expect(await look(photo, person)).toBe('only this one');
    }
    expect(await page()).toMatchObject({ photos: [], cover: null });
  });

  it('is there for everybody after the yes, and gone after a later no', async () => {
    const { farmer, page } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    expect((await photos().approve(idOf(photo))).status).toBe('approved');
    expect(await look(photo, null)).toBe('everybody');
    const shown = { id: idOf(photo), caption: '', width: 64, height: 48 };
    expect(await page()).toMatchObject({ photos: [shown], cover: shown });
    await photos().reject(idOf(photo), 'A face is in the picture');
    expect(await look(photo, null)).toBe('no');
    expect(await page()).toMatchObject({ photos: [], cover: null });
  });

  it('tells the farmer why it was refused, until the caption is new', async () => {
    const { farmer } = await openFarm();
    const [photo] = await addPhotos(farmer, 1);
    await photos().reject(idOf(photo), 'No phone numbers, please');
    const [own] = await photos().listOwn(farmer);
    expect(own).toMatchObject({ status: 'rejected', rejectionReason: 'No phone numbers, please' });
    const changed = await photos().setCaption(farmer, idOf(photo), 'Our kitchen garden');
    expect(changed).toMatchObject({ caption: 'Our kitchen garden', status: 'draft', rejectionReason: '' });
  });

  it('refuses the same decision twice, and one about nothing', async () => {
    const [photo] = await addPhotos((await openFarm()).farmer, 1);
    await photos().approve(idOf(photo));
    await expect(photos().approve(idOf(photo))).rejects.toThrow('The photo is already approved.');
    expect(await refusal(photos().approve(UNKNOWN_ID))).toEqual(['NOT_FOUND']);
  });

  it('shows staff the ones that wait, the oldest first', async () => {
    const [first, second] = [await openFarm(), await openFarm()];
    const [done, old] = await addPhotos(first.farmer, 2);
    shop.time.now = new Date(shop.time.now.getTime() + 1000);
    const [young] = await addPhotos(second.farmer, 1);
    await photos().approve(idOf(done));
    const { rows } = await photos().listAll({ ...PAGE, status: 'draft' });
    expect(idsOf(rows)).toEqual(idsOf([old, young]));
    expect((await photos().listAll(PAGE)).total).toBe(3);
  });
});

describe('R3 photos of another farmer', () => {
  it('cannot be read, changed, moved or deleted', async () => {
    const [owner, other] = [await shop.farmer(), await shop.farmer()];
    const [[photo], [own]] = [await addPhotos(owner, 1), await addPhotos(other, 1)];
    const id = idOf(photo);
    expect(idsOf(await photos().listOwn(other))).toEqual([idOf(own)]);
    expect(await look(photo, other)).toBe('no');
    expect(await refusal(photos().setCaption(other, id, 'Mine now'))).toEqual(['NOT_FOUND']);
    expect(await refusal(photos().reorder(other, [idOf(own), id]))).toEqual(['VALIDATION', 'ids']);
    expect(await refusal(photos().reorder(other, [id]))).toEqual(['VALIDATION', 'ids']);
    expect(await refusal(photos().remove(other, id))).toEqual(['NOT_FOUND']);
    expect(await look(photo, owner)).toBe('only this one');
  });

  it('need a farm first, like products', async () => {
    const work = photos().add(await shop.as('farmer'), await jpeg());
    await expect(work).rejects.toThrow('Tell us about your farm first.');
  });
});

describe('R6 the farmer arranges the page', () => {
  it('puts the photos in order, and the first approved one is the cover', async () => {
    const { farmer, page } = await openFarm();
    const [a, b, c] = idsOf(await addPhotos(farmer, 3));
    await photos().approve(a);
    await photos().approve(b);
    expect(idsOf(await photos().reorder(farmer, [c, b, a]))).toEqual([c, b, a]);
    // The new first one still waits, so the next one stands in for it.
    expect([idsOf((await page()).photos), (await page()).cover.id]).toEqual([[b, a], b]);
    await photos().approve(c);
    expect((await page()).cover.id).toBe(c);
    await photos().remove(farmer, c);
    expect((await page()).cover.id).toBe(b);
    const [last] = idsOf(await addPhotos(farmer, 1));
    expect(idsOf(await photos().listOwn(farmer))).toEqual([b, a, last]);
  });

  it('refuses an order where one is missing or unknown', async () => {
    const farmer = await shop.farmer();
    const [a, b] = idsOf(await addPhotos(farmer, 2));
    for (const ids of [[b], [a, UNKNOWN_ID]]) {
      expect(await refusal(photos().reorder(farmer, ids))).toEqual(['VALIDATION', 'ids']);
    }
    for (const ids of [[a, a], []]) expect(input.photoOrder.safeParse({ ids }).success).toBe(false);
    expect(idsOf(await photos().listOwn(farmer))).toEqual([a, b]);
  });

  it('writes a headline, and an older page that does not send it leaves it alone', async () => {
    const { farmer, page } = await openFarm();
    expect((await page()).headline).toBe('');
    await save(farmer, { headline: '  Sun and water ' });
    await save(farmer);
    expect((await page()).headline).toBe('Sun and water');
    await save(farmer, { headline: '' });
    expect((await page()).headline).toBe('');
  });

  it('shows its favourite products in the chosen order, once they are approved', async () => {
    const { farmer, product, page } = await openFarm();
    const second = await shop.sell({ name: 'Red Apple' }, farmer);
    const draft = await shop.draft(farmer, { name: 'Green Pear' });
    await save(farmer, { favouriteIds: [second, draft, product].map(idOf) });
    expect(idsOf((await page()).favourites)).toEqual([second, product].map(idOf));
    await shop.services.products.remove(farmer, idOf(draft));
    const { favouriteIds } = await farms().getOwn(farmer);
    expect(favouriteIds.map(String)).toEqual([second, product].map(idOf));
  });

  it('refuses favourites of another farm and unknown ones', async () => {
    const [{ farmer, product }, foreign] = [await openFarm(), await openFarm()];
    for (const favouriteIds of [[idOf(foreign.product)], [idOf(product), UNKNOWN_ID]]) {
      expect(await refusal(save(farmer, { favouriteIds }))).toEqual(['VALIDATION', 'favouriteIds']);
    }
  });
});

describe('R6 a farmer who is switched off', () => {
  it('is hidden with every photo, and is back as before when switched on', async () => {
    const { farmer, product, page } = await openFarm();
    const [photo] = await addPhotos(farmer, 2);
    await photos().approve(idOf(photo));
    const [admin, employee] = [await shop.as('admin'), await shop.as('employee')];
    const turn = (active) => shop.services.users.edit(admin, idOf(farmer), { active });
    const isLinked = async () => (await shop.services.products.getFromShop(idOf(product))).farm.open;
    const waiting = async () => (await photos().listAll({ ...PAGE, status: 'draft' })).total;
    const before = await page();
    expect([await isLinked(), await waiting()]).toEqual([true, 1]);

    await turn(false);
    expect([await look(photo, null), await look(photo, employee)]).toEqual(['no', 'only this one']);
    expect(await refusal(page())).toEqual(['NOT_FOUND']);
    // The goods lie in our warehouses, so they stay for sale. Only the link to the page is gone.
    expect([await isLinked(), await waiting()]).toEqual([false, 0]);

    await turn(true);
    expect([await page(), await isLinked(), await waiting()]).toEqual([before, true, 1]);
    expect(await look(photo, null)).toBe('everybody');
  });
});
