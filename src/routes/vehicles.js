import { vehicleView } from '../http/views.js';
import * as input from '../schemas/runs.js';

const access = 'vehicle:manage';

export const vehicleRoutes = ({ vehicles }) => [
  {
    method: 'get',
    path: '/staff/vehicles',
    access,
    query: input.vehiclesQuery,
    pageOf: vehicleView,
    handle: ({ user, query }) => vehicles.list(user, query),
  },
  {
    method: 'post',
    path: '/staff/vehicles',
    access,
    body: input.newVehicle,
    status: 201,
    view: vehicleView,
    handle: ({ user, body }) => vehicles.create(user, body),
  },
  {
    method: 'patch',
    path: '/staff/vehicles/:id',
    access,
    body: input.vehicleChange,
    view: vehicleView,
    handle: ({ user, id, body }) => vehicles.edit(user, id, body),
  },
  {
    method: 'delete',
    path: '/staff/vehicles/:id',
    access,
    status: 204,
    handle: ({ user, id }) => vehicles.remove(user, id),
  },
];
