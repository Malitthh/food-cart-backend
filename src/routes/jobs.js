import { jobView, noticesView, overviewView } from '../http/application-views.js';
import { driverRunView } from '../http/run-views.js';
import * as input from '../schemas/runs.js';

export const jobRoutes = ({ jobs, notices, overview }) => [
  {
    method: 'get',
    path: '/driver/jobs',
    access: 'run:drive',
    view: (found) => found.map(jobView),
    handle: ({ user }) => jobs.list(user),
  },
  {
    method: 'post',
    path: '/driver/jobs/:id/take',
    access: 'run:drive',
    status: 201,
    view: driverRunView,
    handle: ({ user, id }) => jobs.take(user, id),
  },
  {
    method: 'post',
    path: '/driver/runs/:id/give-back',
    access: 'run:drive',
    status: 204,
    handle: ({ user, id }) => jobs.giveBack(user, id),
  },
  {
    method: 'get',
    path: '/notices',
    access: 'profile:own',
    view: noticesView,
    handle: ({ user }) => notices.list(user),
  },
  {
    method: 'post',
    path: '/notices/read',
    access: 'profile:own',
    body: input.noticesRead,
    status: 204,
    handle: ({ user, body }) => notices.read(user, body.ids),
  },
  {
    method: 'post',
    path: '/notices/clear',
    access: 'profile:own',
    body: input.noticesClear,
    status: 204,
    handle: ({ user, body }) => notices.clear(user, body.ids, body.older),
  },
  {
    method: 'get',
    path: '/admin/overview',
    access: 'overview:read',
    view: overviewView,
    handle: () => overview.read(),
  },
];
