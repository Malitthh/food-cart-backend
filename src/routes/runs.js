import { driverRunView, driverView, runView } from '../http/run-views.js';
import * as input from '../schemas/runs.js';

const office = ({ runs }) => [
  {
    method: 'get',
    path: '/staff/drivers',
    access: 'run:plan',
    view: (drivers) => drivers.map(driverView),
    handle: ({ user }) => runs.drivers(user),
  },
  {
    method: 'get',
    path: '/staff/runs',
    access: 'run:plan',
    query: input.runsQuery,
    pageOf: runView,
    handle: ({ user, query }) => runs.list(user, query),
  },
  {
    method: 'post',
    path: '/staff/runs',
    access: 'run:plan',
    body: input.newRun,
    status: 201,
    view: runView,
    handle: ({ user, body }) => runs.plan(user, body),
  },
  {
    method: 'get',
    path: '/staff/runs/:id',
    access: 'run:plan',
    view: runView,
    handle: ({ user, id }) => runs.get(user, id),
  },
  {
    method: 'delete',
    path: '/staff/runs/:id',
    access: 'run:plan',
    status: 204,
    handle: ({ user, id }) => runs.remove(user, id),
  },
];

const driver = ({ runs }) => [
  {
    method: 'get',
    path: '/driver/runs',
    access: 'run:drive',
    query: input.runsQuery,
    pageOf: driverRunView,
    handle: ({ user, query }) => runs.list(user, query),
  },
  {
    method: 'get',
    path: '/driver/runs/:id',
    access: 'run:drive',
    view: driverRunView,
    handle: ({ user, id }) => runs.get(user, id),
  },
  {
    method: 'post',
    path: '/driver/runs/:id/start',
    access: 'run:drive',
    view: driverRunView,
    handle: ({ user, id }) => runs.start(user, id),
  },
  {
    method: 'post',
    path: '/driver/runs/:id/stops',
    access: 'run:drive',
    body: input.stopDone,
    view: driverRunView,
    handle: ({ user, id, body }) => runs.finishStop(user, id, body),
  },
];

export const runRoutes = (services) => [...office(services), ...driver(services)];
