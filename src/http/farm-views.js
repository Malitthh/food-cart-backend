import { productView } from './views.js';

export const photoView = (photo) => ({
  id: String(photo._id),
  caption: photo.caption,
  width: photo.width,
  height: photo.height,
});

export const ownPhotoView = (photo) => ({
  ...photoView(photo),
  status: photo.status,
  rejectionReason: photo.rejectionReason,
  createdAt: photo.createdAt.toISOString(),
});

/** For staff. `product` is null for a photo of the farm page. */
export const photoInsideView = (photo) => ({
  ...ownPhotoView(photo),
  farm: photo.farm,
  product: photo.product && {
    id: String(photo.product._id),
    name: photo.product.name,
    status: photo.product.status,
  },
});

const farmFields = (farm) => ({
  id: String(farm._id),
  name: farm.name,
  // A farm that was saved before farms had a headline has none in the database.
  headline: farm.headline ?? '',
  story: farm.story,
  town: farm.town,
  postalCode: farm.postalCode,
  lat: farm.lat,
  lng: farm.lng,
  products: farm.products,
});

export const farmView = (farm) => ({
  ...farmFields(farm),
  cover: farm.photos.length > 0 ? photoView(farm.photos[0]) : null,
});

export const farmPageView = (farm) => ({
  ...farmView(farm),
  photos: farm.photos.map(photoView),
  favourites: farm.favourites.map(productView),
});

export const ownFarmView = (farm) => ({ ...farmFields(farm), favouriteIds: farm.favouriteIds });
