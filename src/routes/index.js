import { PUBLIC } from '../access.js';
import { adminRoutes } from './admin.js';
import { accountRoutes } from './accounts.js';
import { orderRoutes } from './orders.js';
import { productRoutes } from './products.js';
import { reviewRoutes } from './reviews.js';
import { vehicleRoutes } from './vehicles.js';

/** Every endpoint of the API. The access tests and the check of docs/openapi.yaml walk through this list. */
export function createRoutes({ store, services, sessions, limits }) {
  const health = {
    method: 'get',
    path: '/health',
    access: PUBLIC,
    async handle() {
      await store.ping();
      return { status: 'ok' };
    },
  };
  return [
    health,
    ...accountRoutes({ ...services, sessions, limits }),
    ...productRoutes(services),
    ...reviewRoutes(services),
    ...orderRoutes(services),
    ...vehicleRoutes(services),
    ...adminRoutes(services),
  ];
}
