import { randomBytes } from 'node:crypto';

// Writing and removing one photo. Both rows of it always come and go together.

/** Usual ids can be guessed from the time and a counter. This one is an address, so it is random. */
export const newPhotoId = () => randomBytes(12).toString('hex');

export async function insertPhoto(tx, { bytes, ...photo }) {
  await tx.photoFiles.insert({ _id: photo._id, bytes });
  return tx.photos.insert({ position: 0, caption: '', rejectionReason: '', productId: null, ...photo });
}

/** Nothing happens without an id, because most products have no photo of their own. */
export async function dropPhoto(tx, _id) {
  if (!_id) return;
  await tx.photos.remove({ _id });
  await tx.photoFiles.remove({ _id });
}

export async function dropPhotosOf(tx, product) {
  await dropPhoto(tx, product.photoId);
  await dropPhoto(tx, product.newPhotoId);
}
