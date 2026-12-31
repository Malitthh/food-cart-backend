import { vehicleView } from '../http/views.js';
import * as input from '../schemas/input.js';

const access = 'vehicle:manage';

export const vehicleRoutes = ({ vehicles }) => [
  {
    method: 'get',
    path: '/staff/vehicles',
    access,
    query: input.vehiclesQuery,
    pageOf: vehicleView,
    handle: ({ query }) => vehicles.list(query),
  },
  {
    method: 'post',
    path: '/staff/vehicles',
    access,
    body: input.newVehicle,
    status: 201,
    view: vehicleView,
    handle: ({ body }) => vehicles.create(body),
  },
  {
    method: 'patch',
    path: '/staff/vehicles/:id',
    access,
    body: input.vehicleChange,
    view: vehicleView,
    handle: ({ id, body }) => vehicles.edit(id, body),
  },
  {
    method: 'delete',
    path: '/staff/vehicles/:id',
    access,
    status: 204,
    handle: ({ id }) => vehicles.remove(id),
  },
];
