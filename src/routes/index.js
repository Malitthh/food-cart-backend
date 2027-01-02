import { PUBLIC } from '../access.js';
import { adminRoutes } from './admin.js';
import { accountRoutes } from './accounts.js';
import { applicationRoutes } from './applications.js';
import { calendarRoutes } from './calendar.js';
import { farmRoutes } from './farms.js';
import { jobRoutes } from './jobs.js';
import { menuRoutes } from './menus.js';
import { orderRoutes } from './orders.js';
import { photoRoutes } from './photos.js';
import { productRoutes } from './products.js';
import { ratingRoutes } from './ratings.js';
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
    ...applicationRoutes({ ...services, limits }),
    ...calendarRoutes(services),
    ...farmRoutes(services),
    ...photoRoutes({ ...services, limits }),
    ...productRoutes({ ...services, limits }),
    ...menuRoutes(services),
    ...warehouseRoutes(services),
    ...reviewRoutes(services),
    ...orderRoutes(services),
    ...ratingRoutes(services),
    ...runRoutes(services),
    ...jobRoutes(services),
    ...vehicleRoutes(services),
    ...adminRoutes(services),
  ];
}
