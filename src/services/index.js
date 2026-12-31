import { createAccountService } from './accounts.js';
import { createOrderService } from './orders.js';
import { createPasswords } from './passwords.js';
import { createProductService } from './products.js';
import { createReportService } from './reports.js';
import { createUserService } from './users.js';
import { createVehicleService } from './vehicles.js';

/** Gives every service the parts it needs. */
export function createServices({ store, clock, passwords = createPasswords() }) {
  const accounts = createAccountService({ store, passwords, clock });
  return {
    accounts,
    users: createUserService({ store, accounts }),
    products: createProductService({ store, clock }),
    orders: createOrderService({ store, clock }),
    vehicles: createVehicleService({ store }),
    reports: createReportService({ store, clock }),
  };
}
