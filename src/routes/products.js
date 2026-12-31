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
    view: productView,
    handle: ({ id }) => products.getFromShop(id),
  },
];

const supplier = ({ products }) => [
  {
    method: 'get',
    path: '/supplier/products',
    access: 'product:own',
    query: input.supplierProductsQuery,
    pageOf: productInsideView,
    handle: ({ user, query }) => products.listOwn(user, query),
  },
  {
    method: 'post',
    path: '/supplier/products',
    access: 'product:own',
    body: input.newProduct,
    status: 201,
    view: productInsideView,
    handle: ({ user, body }) => products.create(user, body),
  },
  {
    method: 'patch',
    path: '/supplier/products/:id',
    access: 'product:own',
    body: input.productChange,
    view: productInsideView,
    handle: ({ user, id, body }) => products.edit(user, id, body),
  },
  {
    method: 'delete',
    path: '/supplier/products/:id',
    access: 'product:own',
    status: 204,
    handle: ({ user, id }) => products.remove(user, id),
  },
  {
    method: 'post',
    path: '/supplier/products/:id/stock',
    access: 'product:own',
    body: input.stockChange,
    view: productInsideView,
    handle: ({ user, id, body }) => products.changeOwnStock(user, id, body),
  },
];

const staff = ({ products }) => [
  {
    method: 'get',
    path: '/staff/products',
    access: 'product:review',
    query: input.staffProductsQuery,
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
  {
    method: 'post',
    path: '/staff/products/:id/stock',
    access: 'product:review',
    body: input.stockChange,
    view: productInsideView,
    handle: ({ user, id, body }) => products.changeAnyStock(user, id, body),
  },
];

export const productRoutes = (services) => [...shop(services), ...supplier(services), ...staff(services)];
