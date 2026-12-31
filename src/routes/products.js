import { PUBLIC } from '../access.js';
import { productInsideView, productView } from '../http/views.js';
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

export const productRoutes = (services) => [...shop(services), ...farmer(services), ...staff(services)];
