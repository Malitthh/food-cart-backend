import { memberView, payoutView, userView, warehouseInsideView } from '../http/views.js';
import * as input from '../schemas/input.js';

export const adminRoutes = ({ users, payouts, reports, warehouses }) => [
  {
    method: 'post',
    path: '/admin/warehouses',
    access: 'warehouse:manage',
    body: input.newWarehouse,
    status: 201,
    view: warehouseInsideView,
    handle: ({ body }) => warehouses.create(body),
  },
  {
    method: 'patch',
    path: '/admin/warehouses/:id',
    access: 'warehouse:manage',
    body: input.warehouseChange,
    view: warehouseInsideView,
    handle: ({ id, body }) => warehouses.edit(id, body),
  },
  {
    method: 'get',
    path: '/admin/users',
    access: 'user:manage',
    query: input.usersQuery,
    pageOf: memberView,
    handle: ({ query }) => users.list(query),
  },
  {
    method: 'post',
    path: '/admin/users',
    access: 'user:manage',
    body: input.newUser,
    status: 201,
    view: userView,
    handle: ({ body }) => users.create(body),
  },
  {
    method: 'patch',
    path: '/admin/users/:id',
    access: 'user:manage',
    body: input.userChange,
    view: userView,
    handle: ({ user, id, body }) => users.edit(user, id, body),
  },
  { method: 'get', path: '/admin/payouts', access: 'payout:manage', handle: () => payouts.list() },
  {
    method: 'post',
    path: '/admin/payouts/:id',
    access: 'payout:manage',
    status: 201,
    body: input.payout,
    view: payoutView,
    handle: ({ user, id, body }) => payouts.record(user, id, body.expectedCents),
  },
  {
    method: 'get',
    path: '/admin/reports/sales',
    access: 'report:sales',
    query: input.reportQuery,
    handle: ({ query }) => reports.sales(query),
  },
];
