import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FARMERS } from '../../src/demo-data/partners.js';
import { addPhotos, readPhotos } from '../../src/demo-data/photos.js';
import { LONGEST_SIDE, MAX_BYTES, MAX_PHOTOS } from '../../src/rules/photos.js';
import { createServices } from '../../src/services/index.js';
import { UNKNOWN_ID, farmInput } from '../support/data.js';
import { lookInside, webp } from '../support/pictures.js';
import { cheapPasswords, openStore } from '../support/shop.js';

/** The demo skips the cleaner for these files, so here they must look as if they came out of it. */
async function expectClean(bytes) {
  const inside = await lookInside(bytes);
  expect(inside.format).toBe('webp');
  for (const note of ['exif', 'icc', 'xmp', 'iptc', 'orientation', 'comments', 'pages']) {
    expect(inside[note]).toBeUndefined();
  }
  expect(Math.max(inside.width, inside.height)).toBeLessThanOrEqual(LONGEST_SIDE);
  expect(bytes.length).toBeLessThanOrEqual(MAX_BYTES);
  // The file says its own length at byte 4. Nothing may hide behind the picture.
  expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
}

describe('R6 the photos of the demo farms', () => {
  let store;
  let folder;
  beforeEach(async () => {
    store = await openStore();
    folder = await mkdtemp(join(tmpdir(), 'freshbee-photos-'));
  });
  afterEach(async () => {
    await store.close();
    await rm(folder, { recursive: true });
  });

  it('come from a folder, with their captions, in the order of their numbers', async () => {
    const services = createServices({ store, clock: () => new Date(), passwords: cheapPasswords });
    const account = { name: 'Tom Fraser', email: 'tom@foodcart.example', password: 'Practice-123' };
    const user = await services.accounts.createUser({ ...account, role: 'farmer' });
    await services.farms.save(user, farmInput());
    await mkdir(join(folder, 'orchard'));
    for (const [file, width] of [
      ['02', 20],
      ['01', 10],
      ['03', 30],
    ]) {
      await writeFile(join(folder, 'orchard', `${file}.webp`), await webp(width, 10));
    }
    await writeFile(join(folder, 'orchard', 'notes.txt'), 'not a photo');
    const about = { 'orchard/01.webp': { caption: 'Peaches' }, 'orchard/03.webp': { status: 'draft' } };
    await writeFile(join(folder, 'captions.json'), JSON.stringify(about));

    const farmers = [
      { key: 'orchard', user },
      { key: 'dairy', user: { _id: UNKNOWN_ID } },
    ];
    await addPhotos({ photos: services.photos, farmers, folder: pathToFileURL(`${folder}/`) });

    expect(await store.photos.find({}, { sort: { position: 1 } })).toMatchObject([
      { width: 10, caption: 'Peaches', status: 'approved' },
      { width: 20, caption: '', status: 'approved' },
      { width: 30, caption: '', status: 'draft' },
    ]);
  });

  it('may be missing', () => {
    expect(readPhotos('orchard', pathToFileURL(`${folder}/`))).toEqual([]);
  });

  it('in this repo all say who took them and why we may show them', async () => {
    const root = 'src/demo-data/photos';
    const about = JSON.parse(await readFile(`${root}/captions.json`, 'utf8'));
    const files = (await readdir(root, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && !['README.md', 'CREDITS.md', 'captions.json'].includes(entry.name))
      .map(({ parentPath, name }) => `${parentPath.replaceAll('\\', '/').split('/').at(-1)}/${name}`);
    expect(files.sort()).toEqual(Object.keys(about).sort());
    for (const { key } of FARMERS) {
      const photos = readPhotos(key);
      expect(photos.length).toBeLessThanOrEqual(MAX_PHOTOS);
      for (const { bytes, caption, author, source, licence } of photos) {
        await expectClean(bytes);
        expect([author, licence].every((text) => text?.length > 1)).toBe(true);
        expect(source).toMatch(/^https:\/\//);
        expect(caption.length).toBeLessThanOrEqual(120);
      }
    }
    const credits = await readFile(`${root}/CREDITS.md`, 'utf8');
    for (const [file, { author, source }] of Object.entries(about)) {
      const row = credits.split('\n').find((line) => line.startsWith(`| ${file} `));
      expect(row).toContain(`(${source})`);
      expect(row).toContain(`| ${author} `);
    }
    const known = FARMERS.map(({ key }) => key);
    expect(files.filter((file) => !known.includes(file.split('/')[0]))).toEqual([]);
  });
});
