import { PUBLIC } from '../access.js';
import { placeView, productInsideView, productView } from '../http/views.js';
import { PHOTO_TYPES } from '../rules/photos.js';
import * as input from '../schemas/input.js';

const shop = ({ products }) => [
  {
    method: 'get',
    path: '/products',
    access: PUBLIC,
    query: input.shopQuery,
    pageOf: productView,
    handle: ({ query }) => products.listShop(query),
  },
  {
    method: 'get',
    path: '/products/:id',
    access: PUBLIC,
    query: input.oneProductQuery,
    view: productView,
    handle: ({ id, query }) => products.getFromShop(id, query.at),
  },
];

const farmer = ({ products }) => [
  {
    method: 'get',
    path: '/farm/products',
    access: 'product:own',
    query: input.farmProductsQuery,
    pageOf: productInsideView,
    handle: ({ user, query }) => products.listOwn(user, query),
  },
  {
    method: 'post',
    path: '/farm/products',
    access: 'product:own',
    body: input.newProduct,
    status: 201,
    view: productInsideView,
    handle: ({ user, body }) => products.create(user, body),
  },
  {
    method: 'get',
    path: '/farm/products/:id',
    access: 'product:own',
    view: productInsideView,
    handle: ({ user, id }) => products.getOwn(user, id),
  },
  {
    method: 'patch',
    path: '/farm/products/:id',
    access: 'product:own',
    body: input.productChange,
    view: productInsideView,
    handle: ({ user, id, body }) => products.edit(user, id, body),
  },
  {
    method: 'delete',
    path: '/farm/products/:id',
    access: 'product:own',
    status: 204,
    handle: ({ user, id }) => products.remove(user, id),
  },
];

const staff = ({ products }) => [
  {
    method: 'get',
    path: '/staff/products',
    access: 'product:review',
    query: input.farmProductsQuery,
    pageOf: productInsideView,
    handle: ({ query }) => products.listAll(query),
  },
  {
    method: 'get',
    path: '/staff/products/:id',
    access: 'product:review',
    view: productInsideView,
    handle: ({ id }) => products.getAny(id),
  },
  {
    method: 'post',
    path: '/staff/products/:id/approve',
    access: 'product:review',
    view: productInsideView,
    handle: ({ id }) => products.approve(id),
  },
  {
    method: 'post',
    path: '/staff/products/:id/reject',
    access: 'product:review',
    body: input.rejection,
    view: productInsideView,
    handle: ({ id, body }) => products.reject(id, body.reason),
  },
];

/** What Buttercup proposes. The farm answers, and nothing of it is in the shop before. */
const offersOfStaff = ({ offers }) => [
  {
    method: 'get',
    path: '/staff/farms',
    access: 'product:offer',
    view: (farms) => farms.map(({ _id, name, town }) => placeView({ id: _id, name, town })),
    handle: () => offers.listFarms(),
  },
  {
    method: 'post',
    path: '/staff/products',
    access: 'product:offer',
    body: input.newOffer,
    status: 201,
    view: productInsideView,
    handle: ({ user, body }) => offers.create(user, body),
  },
  {
    method: 'patch',
    path: '/staff/products/:id',
    access: 'product:offer',
    body: input.productChange,
    view: productInsideView,
    handle: ({ user, id, body }) => offers.change(user, id, body),
  },
  {
    method: 'delete',
    path: '/staff/products/:id',
    access: 'product:offer',
    status: 204,
    handle: ({ id }) => offers.withdraw(id),
  },
];

const answers = ({ offers }) => [
  {
    method: 'post',
    path: '/farm/products/:id/accept',
    access: 'product:own',
    body: input.acceptOffer,
    view: productInsideView,
    handle: ({ user, id, body }) => offers.accept(user, id, body),
  },
  {
    method: 'post',
    path: '/farm/products/:id/decline',
    access: 'product:own',
    body: input.declineOffer,
    view: productInsideView,
    handle: ({ user, id, body }) => offers.decline(user, id, body),
  },
];

const photos = ({ productPhotos, limits }) => [
  {
    method: 'post',
    path: '/farm/products/:id/photo',
    access: 'product:own',
    limits: limits.photo,
    upload: PHOTO_TYPES,
    status: 201,
    view: productInsideView,
    handle: ({ user, id, req }) => productPhotos.addOwn(user, id, req.body),
  },
  {
    method: 'post',
    path: '/staff/products/:id/photo',
    access: 'product:offer',
    limits: limits.photo,
    upload: PHOTO_TYPES,
    status: 201,
    view: productInsideView,
    handle: ({ user, id, req }) => productPhotos.addToOffer(user, id, req.body),
  },
  {
    method: 'delete',
    path: '/staff/products/:id/photo',
    access: 'product:offer',
    view: productInsideView,
    handle: ({ user, id }) => productPhotos.removeFromOffer(user, id),
  },
];

export const productRoutes = (parts) => [
  ...shop(parts),
  ...farmer(parts),
  ...staff(parts),
  ...offersOfStaff(parts),
  ...answers(parts),
  ...photos(parts),
];
