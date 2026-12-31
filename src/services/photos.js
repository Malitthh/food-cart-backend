import { randomBytes } from 'node:crypto';
import { mayUse } from '../access.js';
import { AppError, conflict, invalidField, notFound } from '../errors.js';
import { MAX_PHOTOS } from '../rules/photos.js';
import { findPage } from './lists.js';
import { switchedOff } from './switched-off.js';

const IN_ORDER = Object.freeze({ sort: { position: 1, _id: 1 } });
const APPROVED = 'approved';

/** MongoDB hands bytes over in a wrapper of its own, the store in the program does not. */
export const plainBytes = (bytes) => (Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.value()));

/** Photos of farms. The bytes lie in a collection of their own, so no list can load them by accident. */
export function createPhotoService({ store, pictures, clock }) {
  const listOf = (source, farmId) => source.photos.find({ farmId }, IN_ORDER);

  async function refuseMore(source, user) {
    if (!(await source.farms.findOne({ _id: user._id }))) throw conflict('Tell us about your farm first.');
    if ((await source.photos.count({ farmId: user._id })) >= MAX_PHOTOS) {
      throw conflict(`A farm has at most ${MAX_PHOTOS} photos. Delete one first.`);
    }
  }

  /**
   * Two uploads at once would both count 11 photos. Writing the row of the farmer makes them clash,
   * and also stops a photo that arrives while the account ends or is switched off.
   */
  const oneByOne = (user, work) =>
    store.transaction(async (tx) => {
      const active = await tx.users.update({ _id: user._id, active: true }, { $inc: { turns: 1 } });
      if (!active) throw new AppError('NOT_SIGNED_IN', 'Please sign in first.');
      return work(tx);
    });

  async function withFarms(photos) {
    const farms = await store.farms.find({ _id: { $in: photos.map(({ farmId }) => farmId) } });
    const byId = new Map(farms.map((farm) => [String(farm._id), farm]));
    return photos.map((photo) => {
      const { _id, name, town } = byId.get(String(photo.farmId));
      return { ...photo, farm: { id: String(_id), name, town } };
    });
  }

  /** Changes the status only if it is still one of `from`; otherwise says why not. */
  async function review(id, from, changes) {
    const photo = await store.photos.update({ _id: id, status: { $in: from } }, { $set: changes });
    if (photo) return (await withFarms([photo]))[0];
    if (!(await store.photos.findOne({ _id: id }))) throw notFound('The photo');
    throw conflict(`The photo is already ${changes.status}.`);
  }

  const isInside = (photo, reader) =>
    reader && (mayUse(reader.role, 'product:review') || String(reader._id) === String(photo.farmId));

  const isOpen = async (photo) =>
    photo.status === APPROVED && (await switchedOff(store, [photo.farmId])).size === 0;

  return {
    listOwn: (user) => listOf(store, user._id),

    async add(user, sent) {
      // Asked before the slow work, and again when it is done.
      await refuseMore(store, user);
      const { bytes, width, height } = await pictures.clean(sent);
      return oneByOne(user, async (tx) => {
        await refuseMore(tx, user);
        const last = (await listOf(tx, user._id)).at(-1);
        // Usual ids can be guessed from the time and a counter. This one is an address, so it is random.
        const _id = randomBytes(12).toString('hex');
        await tx.photoFiles.insert({ _id, bytes });
        return tx.photos.insert({
          _id,
          farmId: user._id,
          position: last ? last.position + 1 : 0,
          caption: '',
          width,
          height,
          status: 'draft',
          rejectionReason: '',
          createdAt: clock(),
        });
      });
    },

    /** The words may be the reason for a no, so a refused photo goes back to staff with its new caption. */
    async setCaption(user, id, caption) {
      const own = { _id: id, farmId: user._id };
      const again = { caption, status: 'draft', rejectionReason: '' };
      const changed =
        (await store.photos.update({ ...own, status: 'rejected' }, { $set: again })) ??
        (await store.photos.update(own, { $set: { caption } }));
      if (!changed) throw notFound('The photo');
      return changed;
    },

    reorder: (user, ids) =>
      oneByOne(user, async (tx) => {
        const photos = await listOf(tx, user._id);
        if (photos.length !== ids.length || photos.some(({ _id }) => !ids.includes(String(_id)))) {
          throw invalidField('ids', 'Send every photo of your farm once. Load the page again');
        }
        for (const [position, _id] of ids.entries()) await tx.photos.update({ _id }, { $set: { position } });
        return listOf(tx, user._id);
      }),

    remove: (user, id) =>
      store.transaction(async (tx) => {
        if (!(await tx.photos.remove({ _id: id, farmId: user._id }))) throw notFound('The photo');
        await tx.photoFiles.remove({ _id: id });
      }),

    /** Part of ending an account, so it runs in the transaction of the caller. */
    async removeAll(tx, farmId) {
      for (const { _id } of await listOf(tx, farmId)) {
        await tx.photos.remove({ _id });
        await tx.photoFiles.remove({ _id });
      }
    },

    /** Nobody has to look at photos of a farm that is switched off, so those do not wait. */
    async listAll({ status, ...paging }) {
      const farms = await store.farms.find();
      const off = await switchedOff(
        store,
        farms.map(({ _id }) => _id),
      );
      const filter = { ...(status && { status }), $nor: [{ status: 'draft', farmId: { $in: [...off] } }] };
      const found = await findPage(store.photos, filter, { ...paging, sort: { createdAt: 1 } });
      return { ...found, rows: await withFarms(found.rows) };
    },

    approve: (id) => review(id, ['draft', 'rejected'], { status: APPROVED, rejectionReason: '' }),
    reject: (id, reason) => review(id, ['draft', APPROVED], { status: 'rejected', rejectionReason: reason }),

    /** What everybody may see, by farm. @returns {Promise<Map<string, any[]>>} */
    async listShown(farmIds) {
      const photos = await store.photos.find({ farmId: { $in: farmIds }, status: APPROVED }, IN_ORDER);
      return Map.groupBy(photos, ({ farmId }) => String(farmId));
    },

    /**
     * A hidden photo and one that never existed get the same answer.
     * @returns {Promise<{ bytes: Buffer, open: boolean }>} `open` when everybody may see it now
     */
    async read(id, reader) {
      const photo = await store.photos.findOne({ _id: id });
      const open = Boolean(photo) && (await isOpen(photo));
      const maySee = open || (photo && isInside(photo, reader));
      const file = maySee && (await store.photoFiles.findOne({ _id: id }));
      if (!file) throw notFound('The photo');
      return { bytes: plainBytes(file.bytes), open };
    },
  };
}
