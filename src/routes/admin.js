import { userView } from '../http/views.js';
import * as input from '../schemas/input.js';

export const adminRoutes = ({ users, reports }) => [
  {
    method: 'get',
    path: '/admin/users',
    access: 'user:manage',
    query: input.usersQuery,
    pageOf: userView,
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
  {
    method: 'get',
    path: '/admin/reports/sales',
    access: 'report:sales',
    query: input.reportQuery,
    handle: ({ query }) => reports.sales(query),
  },
];
