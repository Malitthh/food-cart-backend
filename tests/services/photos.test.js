import { describe, expect, it } from 'vitest';
import {
  LATITUDE,
  SECRETS,
  gif,
  jpeg,
  lookInside,
  movingPng,
  movingWebp,
  phonePhoto,
  png,
  webp,
} from '../support/pictures.js';
import { idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const photos = () => shop.services.photos;
const files = () => shop.store.photoFiles.count();

describe('R15 a photo tells nothing about the person who took it', () => {
  it('loses the place, the camera, the time and every other note', async () => {
    const farmer = await shop.farmer();
    const sent = await phonePhoto();
    expect((await lookInside(sent)).orientation).toBe(6);
    for (const secret of [LATITUDE, ...SECRETS]) expect(sent.includes(secret)).toBe(true);

    const photo = await photos().add(farmer, sent);

    const { bytes } = await photos().read(idOf(photo), farmer);
    const after = await lookInside(bytes);
    expect(after).toMatchObject({ format: 'webp', width: 40, height: 80 });
    for (const note of ['exif', 'icc', 'xmp', 'iptc', 'orientation', 'comments']) {
      expect(after[note]).toBeUndefined();
    }
    for (const secret of [LATITUDE, ...SECRETS]) expect(bytes.includes(secret)).toBe(false);
  });

  it('is kept only in its new form, apart from the list of photos', async () => {
    const photo = await photos().add(await shop.farmer(), await jpeg());
    expect((await shop.store.photoFiles.find()).map(idOf)).toEqual([idOf(photo)]);
    const [row] = await shop.store.photos.find();
    expect(Object.keys(row)).not.toContain('bytes');
  });
});

describe('R15 a file that is not a photo', () => {
  const script =
    '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>';
  const half = async () => {
    const whole = await jpeg(400, 300);
    return whole.subarray(0, Math.floor(whole.length / 2));
  };
  it.each([
    ['an SVG with a script', () => Buffer.from(script)],
    ['a web page', () => Buffer.from('<html><script>alert(1)</script></html>')],
    ['a GIF', gif],
    ['a moving WebP', movingWebp],
    ['a moving PNG', movingPng],
    ['half a JPEG', half],
    ['nothing', () => Buffer.alloc(0)],
    ['JSON', () => Buffer.from('{}')],
  ])('is refused by its bytes: %s', async (_name, make) => {
    const work = photos().add(await shop.farmer(), await make());
    expect(await refusal(work)).toEqual(['VALIDATION', 'photo']);
    expect(await files()).toBe(0);
  });

  it.each([
    ['JPEG', jpeg],
    ['PNG', png],
    ['WebP', webp],
  ])('is not what a %s is', async (_name, make) => {
    const photo = await photos().add(await shop.farmer(), await make());
    expect(photo).toMatchObject({ caption: '', status: 'draft', rejectionReason: '', width: 64, height: 48 });
  });
});

describe('R15 a photo that is too much', () => {
  it('may have 50 million pixels and not one row more', async () => {
    const farmer = await shop.farmer();
    const largest = await photos().add(farmer, await png(10_000, 5_000));
    expect(largest).toMatchObject({ width: 1600, height: 800 });
    const { details } = await photos()
      .add(farmer, await png(10_000, 5_001))
      .catch((error) => error);
    expect(details.fields.photo).toContain('50 million');
  });

  it('is refused when it is the 13th', async () => {
    const farmer = await shop.farmer();
    const picture = await jpeg();
    const add = () => photos().add(farmer, picture);
    for (let count = 0; count < 11; count += 1) await add();
    expect(await together(add(), add())).toEqual(['CONFLICT', 'ok']);
    expect(await refusal(add())).toEqual(['CONFLICT']);
    expect([(await photos().listOwn(farmer)).length, await files()]).toEqual([12, 12]);
  });
});
