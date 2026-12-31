import { createAccountService } from './accounts.js';
import { createDeliveryService } from './delivery.js';
import { createFavouriteService } from './favourites.js';
import { createOrderService } from './orders.js';
import { createPasswords } from './passwords.js';
import { createProductService } from './products.js';
import { createReportService } from './reports.js';
import { createReviewService } from './reviews.js';
import { createUserService } from './users.js';
import { createVehicleService } from './vehicles.js';

/** Gives every service the parts it needs. */
export function createServices({ store, clock, passwords = createPasswords() }) {
  const accounts = createAccountService({ store, passwords, clock });
  const products = createProductService({ store, clock });
  const delivery = createDeliveryService({ store, clock });
  return {
    accounts,
    users: createUserService({ store, accounts }),
    products,
    favourites: createFavouriteService({ store, products }),
    reviews: createReviewService({ store, products, clock }),
    delivery,
    orders: createOrderService({ store, delivery, clock }),
    vehicles: createVehicleService({ store }),
    reports: createReportService({ store, clock }),
  };
}
