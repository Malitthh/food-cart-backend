import { once } from 'node:events';
import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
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
import { createWorld } from '../support/world.js';

let world;
const open = async (options) => {
  world = await createWorld(options);
  return world;
};
afterEach(() => world.close());

const EIGHT_MB = 8 * 1024 * 1024;
const refusal = ({ status, error }) => [status, Object.keys(error.fields ?? {})];
const REFUSED = [400, ['photo']];

describe('R15 a photo tells nothing about the person who took it', () => {
  it('loses the place, the camera, the time and every other note', async () => {
    const farmer = await (await open()).farmer();
    const sent = await phonePhoto();
    const before = await lookInside(sent);
    expect(before.orientation).toBe(6);
    for (const secret of [LATITUDE, ...SECRETS]) expect(sent.includes(secret)).toBe(true);

    const { status, data } = await farmer.upload('/farm/photos', sent);

    expect([status, data.width, data.height]).toEqual([201, 40, 80]);
    const { body: bytes } = await farmer.get(`/photos/${data.id}`);
    const after = await lookInside(bytes);
    expect(after).toMatchObject({ format: 'webp', width: 40, height: 80 });
    for (const note of ['exif', 'icc', 'xmp', 'iptc', 'orientation', 'comments']) {
      expect(after[note]).toBeUndefined();
    }
    for (const secret of [LATITUDE, ...SECRETS]) expect(bytes.includes(secret)).toBe(false);
  });

  it('is kept only in its new form', async () => {
    const farmer = await (await open()).farmer();
    const { data } = await farmer.upload('/farm/photos', await jpeg());
    const [file, ...more] = await world.store.photoFiles.find();
    expect(more).toEqual([]);
    expect(String(file._id)).toBe(data.id);
    const [row] = await world.store.photos.find();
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
    ['an SVG with a script', () => Buffer.from(script), 'image/svg+xml'],
    ['an SVG that says it is a PNG', () => Buffer.from(script), 'image/png'],
    ['a web page that says it is a JPEG', () => Buffer.from('<html><script>alert(1)</script></html>')],
    ['a GIF', gif, 'image/gif'],
    ['a GIF that says it is a JPEG', gif],
    ['a moving WebP', movingWebp, 'image/webp'],
    ['a moving PNG', movingPng, 'image/png'],
    ['half a JPEG', half],
    ['nothing', () => Buffer.alloc(0)],
    ['a JPEG that says it is text', jpeg, 'text/plain'],
    ['a JPEG that says it is a form', jpeg, 'application/x-www-form-urlencoded'],
    ['JSON', () => Buffer.from('{}'), 'application/json'],
  ])('is refused: %s', async (_name, make, type) => {
    const farmer = await (await open()).farmer();
    const answer = await farmer.upload('/farm/photos', await make(), type);
    expect(refusal(answer)).toEqual(REFUSED);
    expect(await world.store.photoFiles.count()).toBe(0);
    expect(world.log.errors).toEqual([]);
  });

  it.each([
    ['JPEG', jpeg, 'image/jpeg'],
    ['PNG', png, 'image/png'],
    ['WebP', webp, 'image/webp'],
    // Many programs name a file wrongly. The bytes decide, and they are written anew anyway.
    ['PNG that says it is a JPEG', png, 'image/jpeg'],
  ])('is not what a %s is', async (_name, make, type) => {
    const farmer = await (await open()).farmer();
    const { status, data } = await farmer.upload('/farm/photos', await make(), type);
    expect(status).toBe(201);
    expect(data).toMatchObject({ caption: '', status: 'draft', rejectionReason: '', width: 64, height: 48 });
  });

  it('is refused when it is packed, because it could grow on the way in', async () => {
    const farmer = await (await open()).farmer();
    const headers = { 'Content-Type': 'image/jpeg', 'Content-Encoding': 'gzip' };
    const { status } = await farmer.send('post', '/farm/photos', { text: await jpeg(), headers });
    expect(status).toBe(400);
  });
});

describe('R15 a photo that is too much', () => {
  it('may have 8 MB and not one byte more', async () => {
    const farmer = await (await open()).farmer();
    const small = await jpeg();
    const filled = (size) => Buffer.concat([small, Buffer.alloc(size - small.length)]);
    expect((await farmer.upload('/farm/photos', filled(EIGHT_MB))).status).toBe(201);
    expect(refusal(await farmer.upload('/farm/photos', filled(EIGHT_MB + 1)))).toEqual(REFUSED);
  });

  it('may have 50 million pixels and not one row more', async () => {
    const farmer = await (await open()).farmer();
    const sent = [await png(10_000, 5_000), await png(10_000, 5_001)];
    expect((await farmer.upload('/farm/photos', sent[0], 'image/png')).data).toMatchObject({
      width: 1600,
      height: 800,
    });
    const answer = await farmer.upload('/farm/photos', sent[1], 'image/png');
    expect(refusal(answer)).toEqual(REFUSED);
    expect(answer.error.fields.photo).toContain('50 million');
  });

  it('is refused when it is the 13th', async () => {
    const farmer = await (await open()).farmer();
    const picture = await jpeg();
    for (let count = 0; count < 11; count += 1) await farmer.upload('/farm/photos', picture);
    const last = await Promise.all([1, 2].map(() => farmer.upload('/farm/photos', picture)));
    expect(last.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await farmer.upload('/farm/photos', picture)).error.code).toBe('CONFLICT');
    expect((await farmer.get('/farm/photos')).data).toHaveLength(12);
    expect(await world.store.photoFiles.count()).toBe(12);
  });

  it('is slowed down after too many in one hour, for one person only', async () => {
    await open({ settings: { photosPerHour: 2 } });
    const [farmer, other] = [await world.farmer(), await world.farmer()];
    const picture = await jpeg();
    const add = async (who) => (await who.upload('/farm/photos', picture)).status;
    expect([await add(farmer), await add(farmer), await add(farmer)]).toEqual([201, 201, 429]);
    expect(await add(other)).toBe(201);
    const { id } = await world.sell({}, farmer);
    expect((await farmer.upload(`/farm/products/${id}/photo`, picture)).status).toBe(429);
  });
});

/** Says that 8 MB will come, and sends only the start of it. */
function startUpload({ jar }) {
  const headers = { 'Content-Type': 'image/jpeg', 'Content-Length': EIGHT_MB, Cookie: jar.cookie };
  const upload = request(`${world.url}/api/v1/farm/photos`, { method: 'POST', headers });
  upload.on('error', () => undefined);
  upload.write(Buffer.alloc(1000));
  return upload;
}

describe('R15 a large upload from somebody who may not', () => {
  it.each([
    ['guest', 401],
    ['customer', 403],
    ['employee', 403],
  ])('is answered before the photo is read: %s', async (who, expected) => {
    await open();
    const upload = startUpload(who === 'guest' ? world.guest() : await world.as(who));
    const [{ statusCode }] = await once(upload, 'response');
    upload.destroy();
    expect(statusCode).toBe(expected);
  });

  it('is not possible at another address, where 20 kB stay the limit', async () => {
    const farmer = await (await open()).farmer();
    const text = JSON.stringify({ ids: ['x'.repeat(21_000)] });
    expect((await farmer.send('put', '/farm/photos/order', { text })).error.message).toContain('too large');
    const headers = { 'Content-Type': 'image/jpeg' };
    const picture = { text: await jpeg(), headers };
    expect((await farmer.send('put', '/farm/photos/order', picture)).status).toBe(400);
  });

  it('cannot fill the memory with many slow ones', async () => {
    const farmer = await (await open()).farmer();
    const slow = [1, 2, 3, 4].map(() => startUpload(farmer));
    // Three get in and wait for the rest of their photo. Only the one that is too many hears something.
    const [{ statusCode }] = await Promise.race(slow.map((upload) => once(upload, 'response')));
    expect(statusCode).toBe(429);
    const picture = await jpeg();
    const add = async () => (await farmer.upload('/farm/photos', picture)).status;
    expect(await add()).toBe(429);
    for (const upload of slow) upload.destroy();
    await expect.poll(add).toBe(201);
  });
});
