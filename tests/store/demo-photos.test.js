import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FARMERS } from '../../src/demo-data/people.js';
import { addPhotos, readPhotos } from '../../src/demo-data/photos.js';
import { MAX_PHOTOS } from '../../src/rules/photos.js';
import { createServices } from '../../src/services/index.js';
import { UNKNOWN_ID, farmInput } from '../support/data.js';
import { lookInside, webp } from '../support/pictures.js';
import { cheapPasswords, openStore } from '../support/world.js';

describe('R6 the photos of the demo farms', () => {
  let store;
  let folder;
  beforeEach(async () => {
    store = await openStore();
    folder = await mkdtemp(join(tmpdir(), 'pipcart-photos-'));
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
      .filter((entry) => entry.isFile() && !['README.md', 'captions.json'].includes(entry.name))
      .map(({ parentPath, name }) => `${parentPath.replaceAll('\\', '/').split('/').at(-1)}/${name}`);
    expect(files.sort()).toEqual(Object.keys(about).sort());
    for (const { key } of FARMERS) {
      const photos = readPhotos(key);
      expect(photos.length).toBeLessThanOrEqual(MAX_PHOTOS);
      for (const { bytes, caption, author, source, licence } of photos) {
        expect(await lookInside(bytes)).toMatchObject({ format: 'webp' });
        expect([author, licence].every((text) => text?.length > 1)).toBe(true);
        expect(source).toMatch(/^https:\/\//);
        expect(caption.length).toBeLessThanOrEqual(120);
      }
    }
    const known = FARMERS.map(({ key }) => key);
    expect(files.filter((file) => !known.includes(file.split('/')[0]))).toEqual([]);
  });
});
