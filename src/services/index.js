import { randomBytes } from 'node:crypto';
import { createAccountService } from './accounts.js';
import { createApplicationService } from './applications.js';
import { createCalendarService } from './calendar.js';
import { createClosingService } from './closing.js';
import { createDeliveryService } from './delivery.js';
import { createFarmService } from './farms.js';
import { createFavouriteService } from './favourites.js';
import { createJobService } from './jobs.js';
import { createMembershipService } from './memberships.js';
import { createMenuService } from './menus.js';
import { createNoticeService } from './notices.js';
import { createOfferService } from './offers.js';
import { createOrderService } from './orders.js';
import { createOverviewService } from './overview.js';
import { createPasswords } from './passwords.js';
import { createPayoutService } from './payouts.js';
import { createPhotoService } from './photos.js';
import { createPictures } from './pictures.js';
import { createProductReader } from './product-parts.js';
import { createProductPhotoService } from './product-photos.js';
import { createProductService } from './products.js';
import { createRatingService } from './ratings.js';
import { createReportService } from './reports.js';
import { createReviewService } from './reviews.js';
import { createRunService } from './runs.js';
import { createSafe } from './safe.js';
import { createSavedMenuService } from './saved-menus.js';
import { createShelfService } from './shelves.js';
import { createTransferService } from './transfers.js';
import { createUserService } from './users.js';
import { createVehicleService } from './vehicles.js';
import { createWarehouseService } from './warehouses.js';

/**
 * Gives every service the parts it needs. Without a `documentKey` the papers of this run open only in this run:
 * right for a test, and src/server.js does not start like that.
 */
export function createServices({
  store,
  clock,
  passwords = createPasswords(),
  pictures = createPictures(),
  documentKey = randomBytes(32),
}) {
  const notices = createNoticeService({ store, clock });
  const safe = createSafe(documentKey);
  const applications = createApplicationService({ store, pictures, safe, notices, clock });
  const accounts = createAccountService({ store, passwords, clock, applications });
  const shelves = createShelfService({ store, notices, clock });
  const reader = createProductReader({ store });
  const products = createProductService({ store, reader, shelves, clock });
  const warehouses = createWarehouseService({ store, shelves });
  const transfers = createTransferService({ store, shelves, warehouses, notices, clock });
  const memberships = createMembershipService({ store, clock });
  const delivery = createDeliveryService({ store, clock });
  const orders = createOrderService({ store, shelves, transfers, memberships, delivery, notices, clock });
  const payouts = createPayoutService({ store, clock });
  const runs = createRunService({ store, orders, payouts, notices, clock });
  const photos = createPhotoService({ store, pictures, clock });
  const ratings = createRatingService({ store, notices, clock });
  return {
    accounts,
    applications,
    calendar: createCalendarService({ store, payouts, clock }),
    closing: createClosingService({ store, passwords, photos, applications, notices }),
    farms: createFarmService({ store, products, photos }),
    users: createUserService({ store, accounts, warehouses }),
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
    notices,
    runs,
    jobs: createJobService({ store, runs, notices, clock }),
    overview: createOverviewService({ store, applications, payouts, ratings, clock }),
    payouts,
    ratings,
    vehicles: createVehicleService({ store, warehouses }),
    reports: createReportService({ store, shelves, clock }),
  };
}
