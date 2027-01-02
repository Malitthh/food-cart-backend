import { PUBLIC } from '../access.js';
import { invalidField } from '../errors.js';
import { ownOrderView, quoteView, storeOrderView } from '../http/views.js';
import * as input from '../schemas/input.js';

const KEY_HEADER = 'Idempotency-Key';

function readKey(req) {
  const key = input.idempotencyKey.safeParse(req.get(KEY_HEADER));
  if (!key.success)
    throw invalidField(KEY_HEADER, 'Send a new key for each order: 8 to 100 letters, digits, - or _');
  return key.data;
}

const customer = ({ orders, delivery, warehouses }) => [
  {
    method: 'get',
    path: '/delivery/slots',
    access: PUBLIC,
    query: input.slotsQuery,
    async handle({ query }) {
      const { _id } = await warehouses.get(query.warehouseId);
      return delivery.list({ warehouse: { id: String(_id) }, km: 0, transferKm: null });
    },
  },
  {
    method: 'post',
    path: '/orders',
    access: 'order:buy',
    body: input.newOrder,
    status: 201,
    view: ownOrderView,
    async handle({ user, body, req, res }) {
      const { order, created } = await orders.checkout(user, body, readKey(req));
      if (!created) res.status(200);
      return order;
    },
  },
  {
    method: 'post',
    path: '/orders/quote',
    access: PUBLIC,
    body: input.quote,
    view: quoteView,
    handle: ({ user, body }) => orders.quote(user, body),
  },
  {
    method: 'get',
    path: '/orders',
    access: 'order:buy',
    query: input.pageQuery,
    pageOf: ownOrderView,
    handle: ({ user, query }) => orders.listOwn(user, query),
  },
  {
    method: 'get',
    path: '/orders/:id',
    access: 'order:buy',
    view: ownOrderView,
    handle: ({ user, id }) => orders.getOwn(user, id),
  },
  {
    method: 'post',
    path: '/orders/:id/cancel',
    access: 'order:buy',
    view: ownOrderView,
    handle: ({ user, id }) => orders.cancelOwn(user, id),
  },
];

const staff = ({ orders, reports }) => [
  {
    method: 'get',
    path: '/staff/orders',
    access: 'order:manage',
    query: input.staffOrdersQuery,
    pageOf: storeOrderView,
    handle: ({ user, query }) => orders.listAll(user, query),
  },
  {
    method: 'get',
    path: '/staff/orders/:id',
    access: 'order:manage',
    view: storeOrderView,
    handle: ({ user, id }) => orders.getAny(user, id),
  },
  {
    method: 'post',
    path: '/staff/orders/:id/status',
    access: 'order:manage',
    body: input.orderStep,
    view: storeOrderView,
    handle: ({ user, id, body }) => orders.changeStatus(user, id, body),
  },
  {
    method: 'get',
    path: '/staff/summary',
    access: 'order:manage',
    query: input.summaryQuery,
    handle: ({ user, query }) => reports.summary(user, query),
  },
];

export const orderRoutes = (services) => [...customer(services), ...staff(services)];
