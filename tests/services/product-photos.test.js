import { describe, expect, it } from 'vitest';
import { productView } from '../../src/http/views.js';
import * as input from '../../src/schemas/input.js';
import { productInput } from '../support/data.js';
import { jpeg, lookInside, phonePhoto } from '../support/pictures.js';
import { idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const own = () => shop.services.productPhotos;
const photos = () => shop.services.photos;
const products = () => shop.services.products;
const square = () => jpeg(600, 600);
const files = () => shop.store.photoFiles.count();
const opens = (photo, reader = null) =>
  photos()
    .read(photo, reader)
    .then(Boolean, () => false);

/** A product of a farmer that customers can buy. */
async function start() {
  const farmer = await shop.farmer();
  const id = idOf(await shop.sell({ stock: 0 }, farmer));
  const upload = async () => idOf((await own().addOwn(farmer, id, await square())).newPhoto);
  const shown = async () => productView(await products().getFromShop(id)).photoId;
  const mine = () => products().getOwn(farmer, id);
  return { farmer, id, upload, shown, mine };
}

describe('R15 the photo of a product', () => {
  it('comes out as a square of 1000 pixels, without the notes of the phone', async () => {
    const { farmer, id } = await start();
    const { newPhoto, photoId } = await own().addOwn(farmer, id, await phonePhoto(600, 600));
    expect([newPhoto.status, photoId ?? null]).toEqual(['draft', null]);
    const inside = await lookInside((await photos().read(idOf(newPhoto), farmer)).bytes);
    expect(inside).toMatchObject({ format: 'webp', width: 1000, height: 1000 });
    expect([inside.exif, inside.orientation]).toEqual([undefined, undefined]);
  });

  it.each([
    ['599 pixels', 599, 599, 'at least 600 x 600'],
    ['no square', 700, 699, 'square'],
  ])('is refused with %s', async (_name, width, height, words) => {
    const { farmer, id } = await start();
    const { details } = await own()
      .addOwn(farmer, id, await jpeg(width, height))
      .catch((error) => error);
    expect(details.fields.photo).toContain(words);
    expect(await files()).toBe(0);
  });
});

describe('R6 a new photo of a product that is for sale', () => {
  it('waits, while the shop keeps the old one', async () => {
    const { upload, shown, mine } = await start();
    const first = await upload();
    expect([await shown(), await opens(first)]).toEqual([null, false]);
    await photos().approve(first);
    expect([await shown(), await opens(first)]).toEqual([first, true]);

    const second = await upload();
    expect([await shown(), await opens(first), await opens(second)]).toEqual([first, true, false]);
    await photos().approve(second);
    expect([await shown(), await opens(first), await opens(second)]).toEqual([second, false, true]);
    expect([(await mine()).newPhoto ?? null, await files()]).toEqual([null, 1]);
  });

  it('is refused with a reason, and the old one stays', async () => {
    const { upload, shown, mine } = await start();
    const first = await upload();
    await photos().approve(first);
    await photos().reject(await upload(), 'Too dark');
    expect(await shown()).toBe(first);
    expect((await mine()).newPhoto).toMatchObject({ status: 'rejected', rejectionReason: 'Too dark' });
  });

  it('can be taken down later, and the picture from the list comes back', async () => {
    const { upload, shown, mine } = await start();
    const photo = await upload();
    await photos().approve(photo);
    await photos().reject(photo, 'Shows a person');
    expect([await shown(), await opens(photo), (await mine()).image]).toEqual([null, false, 'banana']);
  });

  it('takes the place of one that waits, also in overlapping calls', async () => {
    const { upload } = await start();
    expect(await together(upload(), upload())).toEqual(['ok', 'ok']);
    await upload();
    expect([await shop.store.photos.count(), await files()]).toEqual([1, 1]);
  });

  it('is in the answer, also when the next one takes its place before the answer is ready', async () => {
    const { upload, mine } = await start();
    const { transaction } = shop.store;
    let second;
    // The next upload is saved after this one, and before this one is answered.
    shop.store.transaction = async (work) => {
      const saved = await transaction(work);
      shop.store.transaction = transaction;
      second = await upload();
      return saved;
    };
    const first = await upload();
    expect(first).not.toBe(second);
    expect(idOf((await mine()).newPhoto)).toBe(second);
  });

  it('brings a refused product back to staff', async () => {
    const { id, upload, mine } = await start();
    await products().reject(id, 'We need a photo');
    await upload();
    expect(await mine()).toMatchObject({ status: 'draft', rejectionReason: '' });
  });
});

describe('R6 the photo of a product hides and goes with it', () => {
  it('is hidden while the product is not approved', async () => {
    const { farmer, id, upload } = await start();
    const photo = await upload();
    await photos().approve(photo);
    await products().edit(farmer, id, { farmCents: 9_00 });
    expect([await opens(photo), await opens(photo, farmer)]).toEqual([false, true]);
  });

  it('is hidden with the farm, and the product shows the picture from the list', async () => {
    const { farmer, upload, shown } = await start();
    const [admin, photo] = [await shop.as('admin'), await upload()];
    await photos().approve(photo);
    for (const [active, expected] of [
      [false, [null, false]],
      [true, [photo, true]],
    ]) {
      await shop.services.users.edit(admin, idOf(farmer), { active });
      expect([await shown(), await opens(photo)]).toEqual(expected);
    }
  });

  it('is deleted with the product, and by its farmer', async () => {
    const { farmer, id, upload, shown } = await start();
    const first = await upload();
    await photos().approve(first);
    await photos().remove(farmer, first);
    expect([await shown(), await files()]).toEqual([null, 0]);
    await photos().approve(await upload());
    await upload();
    expect(await files()).toBe(2);
    await products().reject(id, 'Out of season');
    await products().remove(farmer, id);
    expect([await shop.store.photos.count(), await files()]).toEqual([0, 0]);
  });

  it('is not a photo of the farm page', async () => {
    const { farmer, upload } = await start();
    const photo = await upload();
    await photos().approve(photo);
    expect((await shop.services.farms.getFromShop(idOf(farmer))).photos).toEqual([]);
    expect(await refusal(photos().setCaption(farmer, photo, 'Fresh'))).toEqual(['NOT_FOUND']);
  });
});

describe('R16 the photo of an offer', () => {
  async function propose() {
    const [farmer, employee] = [await shop.farmer(), await shop.as('employee')];
    const sent = input.newOffer.parse({ farmId: idOf(farmer), ...productInput() });
    const { offers } = shop.services;
    const id = idOf(await offers.create(employee, sent));
    const accept = (version) => offers.accept(farmer, id, { version });
    const add = async () => own().addToOffer(employee, id, await square());
    const takeOff = () => own().removeFromOffer(employee, id);
    return { farmer, id, offers, accept, add, takeOff };
  }

  it('is part of what the farmer says yes to', async () => {
    const { farmer, accept, add } = await propose();
    const { photoId, offer } = await add();
    expect(offer.version).toBe(2);
    const photo = String(photoId);
    expect([await opens(photo), await opens(photo, farmer)]).toEqual([false, true]);
    expect(await refusal(accept(1))).toEqual(['CONFLICT']);
    expect(String((await accept(2)).photoId)).toBe(photo);
    expect(await opens(photo)).toBe(true);
  });

  it('belongs to staff before the yes and to the farmer after it', async () => {
    const { farmer, id, accept, add, takeOff } = await propose();
    const photo = String((await add()).photoId);
    const addOwn = async (who) => own().addOwn(who, id, await square());
    expect(await refusal(addOwn(farmer))).toEqual(['CONFLICT']);
    expect(await refusal(photos().remove(farmer, photo))).toEqual(['CONFLICT']);
    expect(await refusal(photos().reject(photo, 'Too dark'))).toEqual(['CONFLICT']);
    await accept(2);
    expect(await refusal(add())).toEqual(['CONFLICT']);
    expect(await refusal(takeOff())).toEqual(['CONFLICT']);
    expect((await addOwn(farmer)).newPhoto.status).toBe('draft');
    expect(await refusal(addOwn(await shop.farmer()))).toEqual(['NOT_FOUND']);
  });

  it('goes when staff take it off, or take the offer back', async () => {
    const { id, offers, add, takeOff } = await propose();
    await add();
    expect((await takeOff()).offer.version).toBe(3);
    expect(await refusal(takeOff())).toEqual(['NOT_FOUND']);
    await add();
    await offers.withdraw(id);
    expect([await shop.store.photos.count(), await files()]).toEqual([0, 0]);
  });
});
