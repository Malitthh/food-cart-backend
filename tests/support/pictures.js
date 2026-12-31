import { randomBytes } from 'node:crypto';
import sharp from 'sharp';

/** Every pixel has a random colour, so the file is as large as such a picture can get. */
export const noise = (width, height = width) =>
  sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } });

const plain = (width, height, background = '#3a7d44') =>
  sharp({ create: { width, height, channels: 3, background } });

export const jpeg = (width = 64, height = 48) => plain(width, height).jpeg().toBuffer();
export const png = (width = 64, height = 48) => plain(width, height).png().toBuffer();
export const webp = (width = 64, height = 48) => plain(width, height).webp().toBuffer();
export const gif = () => plain(16, 16).gif().toBuffer();

/** Text that stands in the file as it is, so a test can search for it afterwards. */
export const SECRETS = Object.freeze(['Secret Phone 9', 'Ruby at home', '2026:04:30 07:15:00']);

/** 27° 33' 12" as it stands in the file: six numbers of four bytes. */
export const LATITUDE = Buffer.from(new Uint32Array([27, 1, 33, 1, 12, 1]).buffer);

/** Like a photo from a phone held upright: the pixels lie on their side, and it knows where it was taken. */
export const phonePhoto = (width = 80, height = 40) =>
  plain(width, height)
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Model: SECRETS[0], ImageDescription: SECRETS[1] },
      IFD2: { DateTimeOriginal: SECRETS[2] },
      IFD3: {
        GPSLatitudeRef: 'S',
        GPSLatitude: '27/1 33/1 12/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '152/1 16/1 0/1',
      },
    })
    .toBuffer();

export const movingWebp = () =>
  sharp(randomBytes(20 * 40 * 3), { raw: { width: 20, height: 40, channels: 3, pageHeight: 20 } })
    .webp({ loop: 0, delay: [100, 100] })
    .toBuffer();

/** A PNG that announces two frames. Readers that do not know the mark show the first one. */
export async function movingPng() {
  const still = await png();
  const mark = Buffer.concat([
    Buffer.from([0, 0, 0, 8]),
    Buffer.from('acTL'),
    Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]),
  ]);
  const checksum = Buffer.from([0xf3, 0x8d, 0x93, 0x70]);
  const afterHead = 33;
  return Buffer.concat([still.subarray(0, afterHead), mark, checksum, still.subarray(afterHead)]);
}

/** What another program finds in the bytes. */
export const lookInside = (bytes) => sharp(bytes).metadata();
