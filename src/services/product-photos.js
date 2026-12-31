import { conflict, notFound } from '../errors.js';
import { PRODUCT_PHOTO } from '../rules/photos.js';
import { isOffer, nextOffer } from '../rules/products.js';
import { dropPhoto, insertPhoto, newPhotoId } from './photo-rows.js';

const same = (one, other) => String(one) === String(other);

/** A photo of a product hangs on its row: `photoId` is the one that shows, `newPhotoId` the one that waits. */
async function setPhotos(tx, product, changes) {
  const saved = await tx.products.update({ _id: product._id, status: product.status }, { $set: changes });
  if (!saved) throw conflict('This product changed a moment ago. Load it again.');
  return saved;
}

async function getProduct(source, filter) {
  const product = await source.products.findOne(filter);
  if (!product) throw notFound('The product');
  return product;
}

function refuseOffer(product) {
  if (isOffer(product)) throw conflict('This photo belongs to an offer that the farm has not accepted.');
}

function refuseAccepted(product) {
  if (!isOffer(product)) throw conflict('This product belongs to the farm. Only the farm can change it.');
}

/** Part of a review: the new photo takes the place of the old one, or the shop goes back to the list picture. */
export async function placeReviewed(tx, photo) {
  const product = await getProduct(tx, { _id: photo.productId });
  refuseOffer(product);
  if (photo.status === 'approved') {
    if (!same(product.photoId, photo._id)) await dropPhoto(tx, product.photoId);
    await setPhotos(tx, product, { photoId: photo._id, newPhotoId: null });
  } else if (same(product.photoId, photo._id)) {
    // The farmer reads the reason at the refused photo, unless a newer one waits already.
    await setPhotos(tx, product, { photoId: null, newPhotoId: product.newPhotoId ?? photo._id });
    if (product.newPhotoId) await dropPhoto(tx, photo._id);
  }
}

/** Part of deleting one photo. */
export async function takeOff(tx, photo) {
  const product = await getProduct(tx, { _id: photo.productId });
  refuseOffer(product);
  const without = (id) => (!id || same(id, photo._id) ? null : id);
  await setPhotos(tx, product, {
    photoId: without(product.photoId),
    newPhotoId: without(product.newPhotoId),
  });
}

/** One photo of its own for a product, instead of the picture from the list. */
export function createProductPhotoService({ store, pictures, reader, clock }) {
  /** Asks before the slow work and again when it is done, because the product may have changed meanwhile. */
  async function hang(filter, refuse, sent, place) {
    refuse(await getProduct(store, filter));
    const picture = await pictures.clean(sent, PRODUCT_PHOTO);
    const _id = newPhotoId();
    const [saved, photo] = await store.transaction(async (tx) => {
      const product = await getProduct(tx, filter);
      refuse(product);
      const { changes, status, old } = place(product, _id);
      const changed = await setPhotos(tx, product, changes);
      await dropPhoto(tx, old);
      const owners = { farmId: product.farmId, productId: product._id };
      const row = { _id, ...owners, ...picture, status, createdAt: clock() };
      return [changed, await insertPhoto(tx, row)];
    });
    const answer = await reader.insideOne(saved);
    // The next upload may have taken its place already, so this photo is not looked up again.
    return same(saved.newPhotoId, _id) ? { ...answer, newPhoto: photo } : answer;
  }

  return {
    /** The product stays in the shop with its old picture until staff say yes to the new one. */
    addOwn: (user, id, sent) =>
      hang({ _id: id, farmId: user._id }, refuseOffer, sent, (product, newId) => ({
        status: 'draft',
        old: product.newPhotoId,
        changes: {
          newPhotoId: newId,
          // The photo may be the answer to a no, like any other change of a refused product.
          ...(product.status === 'rejected' && { status: 'draft', rejectionReason: '' }),
        },
      })),

    /** Staff chose this photo, so only the yes of the farm is missing. It is a new version of the offer. */
    addToOffer: (staff, id, sent) =>
      hang({ _id: id }, refuseAccepted, sent, (product, newId) => ({
        status: 'approved',
        old: product.photoId,
        changes: { photoId: newId, offer: nextOffer(product.offer, staff, clock()) },
      })),

    async removeFromOffer(staff, id) {
      const saved = await store.transaction(async (tx) => {
        const product = await getProduct(tx, { _id: id });
        refuseAccepted(product);
        if (!product.photoId) throw notFound('The photo');
        await dropPhoto(tx, product.photoId);
        const offer = nextOffer(product.offer, staff, clock());
        return setPhotos(tx, product, { photoId: null, offer });
      });
      return reader.insideOne(saved);
    },
  };
}
