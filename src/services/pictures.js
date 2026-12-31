import sharp from 'sharp';
import { AppError, invalidField } from '../errors.js';
import { LONGEST_SIDE, MAX_BYTES, MAX_PIXELS, QUALITY_STEPS } from '../rules/photos.js';

const AT_ONCE = 2;
const LONGEST_SECONDS = 20;

// The library also reads SVG, GIF, TIFF and more. Code that never runs cannot be attacked, so only three stay.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['VipsForeignLoadJpegBuffer', 'VipsForeignLoadPngBuffer', 'VipsForeignLoadWebpBuffer'],
});
// Its memory of earlier pictures would only keep photos that somebody has deleted.
sharp.cache(false);

const refuse = (message) => invalidField('photo', message);
const UNREADABLE =
  'This picture cannot be read. Choose a JPEG, PNG or WebP picture that opens on your screen';

/** Lets a few jobs run and makes the others wait, because each one needs memory for all its pixels. */
export function createQueue(atOnce) {
  const waiting = [];
  let running = 0;
  return async (work) => {
    if (running >= atOnce) await new Promise((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await work();
    } finally {
      // The place goes straight to the next one, so nobody can slip in between.
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

/** The library shows only the first frame of a moving PNG and does not say so. The frames are announced early. */
function isMovingPng(bytes) {
  const pixels = bytes.indexOf('IDAT');
  return bytes.subarray(0, Math.max(pixels, 0)).includes('acTL');
}

/** Reads only the head of the file, so a picture that is too large is never unpacked. */
async function checkHead(bytes) {
  const { format, pages = 1, width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
  if (pages > 1 || (format === 'png' && isMovingPng(bytes))) {
    throw refuse('Choose a picture that does not move');
  }
  if (width * height > MAX_PIXELS) throw refuse(`Use at most ${MAX_PIXELS / 1_000_000} million pixels`);
}

/** Only the colours of the pixels come out: no place, no camera, no hidden preview, nothing behind the picture. */
const pixelsOf = (bytes) =>
  sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' })
    .timeout({ seconds: LONGEST_SECONDS })
    .autoOrient()
    .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

async function read(bytes) {
  try {
    await checkHead(bytes);
    return await pixelsOf(bytes);
  } catch (error) {
    throw error instanceof AppError ? error : refuse(UNREADABLE);
  }
}

async function write({ data, info }) {
  const raw = { width: info.width, height: info.height, channels: info.channels };
  for (const { side, quality } of QUALITY_STEPS) {
    const { data: small, info: made } = await sharp(data, { raw })
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
    if (small.length <= MAX_BYTES) return { bytes: small, width: made.width, height: made.height };
  }
  throw refuse('This picture has too many details. Choose another one');
}

/**
 * Turns what somebody sent into a picture of our own. Nothing of the sent file is kept.
 * @returns {{ clean: (bytes: Buffer) => Promise<{ bytes: Buffer, width: number, height: number }> }}
 */
export function createPictures() {
  const inQueue = createQueue(AT_ONCE);
  return { clean: (bytes) => inQueue(async () => write(await read(bytes))) };
}
