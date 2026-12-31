import { PUBLIC } from '../access.js';
import { adminRoutes } from './admin.js';
import { accountRoutes } from './accounts.js';
import { calendarRoutes } from './calendar.js';
import { farmRoutes } from './farms.js';
import { menuRoutes } from './menus.js';
import { orderRoutes } from './orders.js';
import { photoRoutes } from './photos.js';
import { productRoutes } from './products.js';
import { reviewRoutes } from './reviews.js';
import { runRoutes } from './runs.js';
import { vehicleRoutes } from './vehicles.js';
import { warehouseRoutes } from './warehouses.js';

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
    ...calendarRoutes(services),
    ...farmRoutes(services),
    ...photoRoutes({ ...services, limits }),
    ...productRoutes({ ...services, limits }),
    ...menuRoutes(services),
    ...warehouseRoutes(services),
    ...reviewRoutes(services),
    ...orderRoutes(services),
    ...runRoutes(services),
    ...vehicleRoutes(services),
    ...adminRoutes(services),
  ];
}
