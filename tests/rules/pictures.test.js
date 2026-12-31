import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { FARM_PHOTO, MAX_BYTES } from '../../src/rules/photos.js';
import { plainBytes } from '../../src/services/photos.js';
import { createPictures, createQueue } from '../../src/services/pictures.js';
import { lookInside, noise, png } from '../support/pictures.js';

const { clean: make } = createPictures();
const clean = (bytes, kind = FARM_PHOTO) => make(bytes, kind);

describe('R15 the picture we keep', () => {
  it('stays under the limit, also when it is nothing but noise', async () => {
    const sent = await noise(2000, 1500).jpeg({ quality: 60 }).toBuffer();
    const { bytes, width, height } = await clean(sent);
    expect(bytes.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(await lookInside(bytes)).toMatchObject({ format: 'webp', width, height });
  }, 60_000);

  it.each([
    ['wide', 3200, 1000, 1600, 500],
    ['high', 1000, 3200, 500, 1600],
    ['small', 100, 50, 100, 50],
  ])('has at most 1600 pixels on its longest side: %s', async (_name, width, height, ...expected) => {
    const made = await clean(await png(width, height));
    expect([made.width, made.height]).toEqual(expected);
  });

  it('is found in the wrapper of MongoDB too', () => {
    const bytes = Buffer.from('picture');
    expect(plainBytes(bytes)).toBe(bytes);
    expect(plainBytes(new mongoose.mongo.Binary(bytes))).toEqual(bytes);
  });
});

describe('R15 how many pictures are unpacked at once', () => {
  it('is never more than two, and a broken one gives its place back', async () => {
    const inQueue = createQueue(2);
    const seen = { now: 0, most: 0 };
    const job = (number) => async () => {
      seen.now += 1;
      seen.most = Math.max(seen.most, seen.now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      seen.now -= 1;
      if (number % 3 === 0) throw new Error('broken');
      return number;
    };
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7].map((number) => inQueue(job(number))));
    expect(seen).toEqual({ now: 0, most: 2 });
    expect(results.map(({ value }) => value)).toEqual([1, 2, undefined, 4, 5, undefined, 7]);
  });
});
