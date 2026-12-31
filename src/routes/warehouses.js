import { PUBLIC } from '../access.js';
import {
  nearestView,
  productInsideView,
  shelfView,
  transferView,
  warehouseView,
  warehouseWatchView,
} from '../http/views.js';
import { BONUS, DELIVERY, PLUS, TRANSFER } from '../rules/money.js';
import { BULK_SHARE_PERCENT, SHARE_PERCENT } from '../rules/prices.js';
import * as input from '../schemas/input.js';

const prices = { ...DELIVERY, plus: PLUS, transfer: TRANSFER };
const terms = { sharePercent: SHARE_PERCENT, bulkSharePercent: BULK_SHARE_PERCENT, bonus: BONUS };

const forEverybody = ({ warehouses }) => [
  // The screens show these numbers, so they can never differ from what we charge.
  { method: 'get', path: '/prices', access: PUBLIC, handle: async () => prices },
  // What stays with us is between us and the farmers.
  { method: 'get', path: '/terms', access: 'terms:read', handle: async () => terms },
  {
    method: 'get',
    path: '/warehouses',
    access: PUBLIC,
    view: (found) => found.map(warehouseView),
    handle: () => warehouses.listOpen(),
  },
  {
    method: 'get',
    path: '/warehouses/nearest',
    access: PUBLIC,
    query: input.nearestQuery,
    view: nearestView,
    handle: ({ query }) => warehouses.nearest(query),
  },
];

const farmer = ({ shelves, transfers }) => [
  {
    method: 'get',
    path: '/farm/stock',
    access: 'product:own',
    query: input.stockQuery,
    pageOf: shelfView,
    handle: ({ user, query }) => shelves.list(query, { farmId: user._id }),
  },
  {
    method: 'get',
    path: '/farm/deliveries',
    access: 'product:own',
    query: input.transfersQuery,
    pageOf: transferView,
    handle: ({ user, query }) => transfers.list(query, { 'from.id': user._id }),
  },
  {
    method: 'post',
    path: '/farm/deliveries',
    access: 'product:own',
    body: input.farmDelivery,
    status: 201,
    view: transferView,
    handle: ({ user, body }) => transfers.announce(user, body),
  },
  {
    method: 'post',
    path: '/farm/deliveries/:id/cancel',
    access: 'product:own',
    view: transferView,
    handle: ({ user, id }) => transfers.cancelOwn(user, id),
  },
];

const staff = ({ warehouses, shelves, transfers, products }) => [
  {
    method: 'get',
    path: '/staff/warehouses',
    access: 'stock:manage',
    view: (found) => found.map(warehouseWatchView),
    handle: () => warehouses.watchAll(),
  },
  {
    method: 'get',
    path: '/staff/stock',
    access: 'stock:manage',
    query: input.stockQuery,
    pageOf: shelfView,
    handle: ({ query }) => shelves.list(query),
  },
  {
    method: 'post',
    path: '/staff/products/:id/stock',
    access: 'stock:manage',
    body: input.stockChange,
    view: productInsideView,
    async handle({ user, id, body }) {
      await shelves.correct(user, id, body);
      return products.getAny(id);
    },
  },
  {
    method: 'get',
    path: '/staff/transfers',
    access: 'stock:manage',
    query: input.transfersQuery,
    pageOf: transferView,
    handle: ({ query }) => transfers.list(query),
  },
  {
    method: 'post',
    path: '/staff/transfers',
    access: 'stock:manage',
    body: input.newTransfer,
    status: 201,
    view: transferView,
    handle: ({ body }) => transfers.plan(body),
  },
  {
    method: 'post',
    path: '/staff/transfers/:id/send',
    access: 'stock:manage',
    view: transferView,
    handle: ({ id }) => transfers.send(id),
  },
  {
    method: 'post',
    path: '/staff/transfers/:id/receive',
    access: 'stock:manage',
    body: input.receipt,
    view: transferView,
    handle: ({ user, id, body }) => transfers.receive(user, id, body),
  },
  {
    method: 'post',
    path: '/staff/transfers/:id/cancel',
    access: 'stock:manage',
    view: transferView,
    handle: ({ id }) => transfers.cancel(id),
  },
];

export const warehouseRoutes = (services) => [
  ...forEverybody(services),
  ...farmer(services),
  ...staff(services),
];
