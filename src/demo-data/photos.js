import sharp from 'sharp';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const FOLDER = new URL('./photos/', import.meta.url);

/**
 * The photos that lie in the folder of this farm, in the order of their numbers. No folder means no photos.
 * @param {string} key @param {URL} [folder]
 */
export function readPhotos(key, folder = FOLDER) {
  const own = new URL(`${key}/`, folder);
  const list = new URL('captions.json', folder);
  if (!existsSync(own)) return [];
  const about = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : {};
  return readdirSync(own)
    .filter((file) => /^\d\d\.webp$/.test(file))
    .sort()
    .map((file) => ({ caption: '', ...about[`${key}/${file}`], bytes: readFileSync(new URL(file, own)) }));
}

/**
 * The photos of this repo are clean already, and a test proves it for every file. Making them new at each start
 * would cost seconds and some of their quality.
 */
export const alreadyClean = {
  async clean(bytes) {
    const { width, height } = await sharp(bytes).metadata();
    return { bytes, width, height };
  },
};

/** Hangs them on the page of the farm the way it happens in real life, so the demo shows what the API makes of them. */
export async function addPhotos({ photos, farmers, folder }) {
  for (const { key, user } of farmers) {
    for (const { bytes, caption, status = 'approved' } of readPhotos(key, folder)) {
      const { _id } = await photos.add(user, bytes);
      await photos.setCaption(user, _id, caption);
      if (status === 'approved') await photos.approve(_id);
    }
  }
}
