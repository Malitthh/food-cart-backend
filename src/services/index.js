import { createAccountService } from './accounts.js';
import { createCalendarService } from './calendar.js';
import { createClosingService } from './closing.js';
import { createDeliveryService } from './delivery.js';
import { createFarmService } from './farms.js';
import { createFavouriteService } from './favourites.js';
import { createMembershipService } from './memberships.js';
import { createMenuService } from './menus.js';
import { createOfferService } from './offers.js';
import { createOrderService } from './orders.js';
import { createPasswords } from './passwords.js';
import { createPayoutService } from './payouts.js';
import { createPhotoService } from './photos.js';
import { createPictures } from './pictures.js';
import { createProductReader } from './product-parts.js';
import { createProductPhotoService } from './product-photos.js';
import { createProductService } from './products.js';
import { createReportService } from './reports.js';
import { createReviewService } from './reviews.js';
import { createRunService } from './runs.js';
import { createSavedMenuService } from './saved-menus.js';
import { createShelfService } from './shelves.js';
import { createTransferService } from './transfers.js';
import { createUserService } from './users.js';
import { createVehicleService } from './vehicles.js';
import { createWarehouseService } from './warehouses.js';

/** Gives every service the parts it needs. */
export function createServices({ store, clock, passwords = createPasswords(), pictures = createPictures() }) {
  const accounts = createAccountService({ store, passwords, clock });
  const shelves = createShelfService({ store, clock });
  const reader = createProductReader({ store });
  const products = createProductService({ store, reader, shelves, clock });
  const warehouses = createWarehouseService({ store, shelves });
  const transfers = createTransferService({ store, shelves, warehouses, clock });
  const memberships = createMembershipService({ store, clock });
  const delivery = createDeliveryService({ store, clock });
  const orders = createOrderService({ store, shelves, transfers, memberships, delivery, clock });
  const payouts = createPayoutService({ store, clock });
  const photos = createPhotoService({ store, pictures, clock });
  return {
    accounts,
    calendar: createCalendarService({ store, clock }),
    closing: createClosingService({ store, passwords, photos }),
    farms: createFarmService({ store, products, photos }),
    users: createUserService({ store, accounts }),
    photos,
    products,
    productPhotos: createProductPhotoService({ store, pictures, reader, clock }),
    offers: createOfferService({ store, reader, clock }),
    menus: createMenuService({ products }),
    savedMenus: createSavedMenuService({ store }),
    shelves,
    warehouses,
    transfers,
    memberships,
    favourites: createFavouriteService({ store, products }),
    reviews: createReviewService({ store, products, clock }),
    delivery,
    orders,
    runs: createRunService({ store, orders, payouts, clock }),
    payouts,
    vehicles: createVehicleService({ store, warehouses }),
    reports: createReportService({ store, shelves, clock }),
  };
}
