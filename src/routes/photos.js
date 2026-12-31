import { PUBLIC } from '../access.js';
import { ownPhotoView, photoInsideView } from '../http/farm-views.js';
import { PHOTO_TYPES } from '../rules/photos.js';
import * as input from '../schemas/input.js';

// Only the browser of one person may keep it. A shared copy would live on after the photo is deleted.
const A_WEEK = 'private, max-age=604800, immutable';

const forEverybody = ({ photos }) => [
  {
    method: 'get',
    path: '/photos/:id',
    access: PUBLIC,
    sends: 'image/webp',
    async handle({ user, id, res }) {
      const { bytes, open } = await photos.read(id, user);
      if (open) res.set('Cache-Control', A_WEEK);
      return bytes;
    },
  },
];

const farmer = ({ photos, limits }) => [
  {
    method: 'get',
    path: '/farm/photos',
    access: 'farm:own',
    view: (found) => found.map(ownPhotoView),
    handle: ({ user }) => photos.listOwn(user),
  },
  {
    method: 'post',
    path: '/farm/photos',
    access: 'farm:own',
    limits: limits.photo,
    upload: PHOTO_TYPES,
    status: 201,
    view: ownPhotoView,
    handle: ({ user, req }) => photos.add(user, req.body),
  },
  {
    method: 'put',
    path: '/farm/photos/order',
    access: 'farm:own',
    body: input.photoOrder,
    view: (found) => found.map(ownPhotoView),
    handle: ({ user, body }) => photos.reorder(user, body.ids),
  },
  {
    method: 'patch',
    path: '/farm/photos/:id',
    access: 'farm:own',
    body: input.photoCaption,
    view: ownPhotoView,
    handle: ({ user, id, body }) => photos.setCaption(user, id, body.caption),
  },
  {
    method: 'delete',
    path: '/farm/photos/:id',
    access: 'farm:own',
    status: 204,
    handle: ({ user, id }) => photos.remove(user, id),
  },
];

const staff = ({ photos }) => [
  {
    method: 'get',
    path: '/staff/photos',
    access: 'product:review',
    query: input.staffPhotosQuery,
    pageOf: photoInsideView,
    handle: ({ query }) => photos.listAll(query),
  },
  {
    method: 'post',
    path: '/staff/photos/:id/approve',
    access: 'product:review',
    view: photoInsideView,
    handle: ({ id }) => photos.approve(id),
  },
  {
    method: 'post',
    path: '/staff/photos/:id/reject',
    access: 'product:review',
    body: input.rejection,
    view: photoInsideView,
    handle: ({ id, body }) => photos.reject(id, body.reason),
  },
];

export const photoRoutes = (parts) => [...forEverybody(parts), ...farmer(parts), ...staff(parts)];
