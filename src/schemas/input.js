import { z } from 'zod';
import { ROLES } from '../access.js';
import { isAbn } from '../rules/business.js';
import { WINDOWS } from '../rules/delivery.js';
import { SOLD_FOODS } from '../rules/foods.js';
import { ORDER_STATES, RUN_STATES, STAFF_STEPS, TRANSFER_STATES } from '../rules/order-states.js';
import { PASSWORD_LENGTH } from '../rules/passwords.js';
import { MAX_FAVOURITES, MAX_PHOTOS } from '../rules/photos.js';
import {
  CATEGORIES,
  FOOD_AND_PACK,
  MAX_STOCK,
  PRODUCT_STATES,
  REVIEW_STATES,
  hasFoodAndPack,
} from '../rules/products.js';
import { MAX_ORDER_CENTS, MAX_PAYOUT_CENTS } from '../rules/money.js';
import { MAX_ITEMS, MAX_PER_DELIVERY, MAX_PLACES, VEHICLE_TYPES } from '../rules/space.js';
import { WAY_KINDS } from '../rules/ways.js';
import {
  cents,
  day,
  decimal,
  id,
  list,
  longText,
  onlyTrue,
  paging,
  rawText,
  reason,
  search,
  text,
  whole,
} from './common.js';
import { orderMeals } from './menus.js';

export { id };

// Strict objects refuse unknown fields. That stops `role` at sign-up, prices in a basket and `{ "$gt": "" }` alike.

const name = text(3, 60);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Use at most 254 characters')
  .pipe(z.email('Enter a valid email address'));
const PHONE_HELP = 'Enter a phone number with 9 to 15 digits';
const phone = z
  .string()
  .trim()
  .regex(/^\+?\d(?:[ -]?\d){8,14}$/, PHONE_HELP);
const phoneOrEmpty = z
  .string()
  .trim()
  .regex(/^(?:\+?\d(?:[ -]?\d){8,14})?$/, PHONE_HELP);

const PASSWORD_HELP = `Use ${PASSWORD_LENGTH.min} to ${PASSWORD_LENGTH.max} characters, such as three or four words`;
const newPassword = rawText(PASSWORD_LENGTH.min, PASSWORD_LENGTH.max, PASSWORD_HELP);
// Longer than a new one may be, so an old rule never locks somebody out.
const oldPassword = rawText(1, 200);

const postalCode = z.string().regex(/^\d{4}$/, 'Enter the 4 digits of the postcode');
const pin = z.strictObject({ lat: decimal(-90, 90), lng: decimal(-180, 180) }).optional();
const suburb = { city: text(2, 60), postalCode, pin };

const address = z.strictObject({
  name,
  phone,
  line1: text(3, 100),
  line2: text(0, 100),
  ...suburb,
});

const atLeastOneField = (value) => Object.keys(value).length > 0;
const NOTHING_TO_CHANGE = { message: 'Send at least one field to change' };

// `as` offers only the doors that are open to everybody. Workers get their role from an admin.
export const signup = z.strictObject({
  name,
  email,
  password: newPassword,
  as: z.enum(['customer', 'restaurant', 'farmer']).default('customer'),
});
export const login = z.strictObject({ email, password: oldPassword });
export const profile = z
  .strictObject({ name, phone: phoneOrEmpty, address: address.nullable() })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const passwordChange = z.strictObject({ current: oldPassword, next: newPassword });

/** Asked again, so nobody closes an account on a phone that lies open. */
export const closing = z.strictObject({ password: oldPassword });

const listOnce = { message: 'List each one once' };
const areUnique = (ids) => new Set(ids).size === ids.length;
export const farm = z.strictObject({
  name,
  story: longText(20, 800),
  town: text(2, 60),
  postalCode,
  pin,
  // Missing means "as it was", so an older page that does not know them deletes nothing.
  headline: text(0, 80).optional(),
  favouriteIds: list(id, 0, MAX_FAVOURITES).refine(areUnique, listOnce).optional(),
});
export const photoCaption = z.strictObject({ caption: text(0, 120) });
export const photoOrder = z.strictObject({
  ids: list(id, 1, MAX_PHOTOS).refine(areUnique, listOnce),
});
const ABN_HELP = 'This is not an ABN. Check the 11 digits';
export const business = z.strictObject({
  name,
  abn: z
    .string()
    // 11 digits, and room for spaces between them.
    .max(20, ABN_HELP)
    .transform((value) => value.replaceAll(' ', ''))
    .refine(isAbn, ABN_HELP),
});
export const placesQuery = z.strictObject({ q: text(2, 60) });
export const plus = z.strictObject({ active: z.boolean() });

const buildingFields = { name, line1: text(3, 100), phone };
export const newWarehouse = z.strictObject({ ...buildingFields, town: text(2, 60), postalCode, pin });
export const warehouseChange = z
  .strictObject({ ...buildingFields, active: z.boolean() })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const nearestQuery = z.strictObject({ city: text(2, 60), postalCode });
export const slotsQuery = z.strictObject({ warehouseId: id });

const farmCents = cents(50, 10_000_00);
const productFields = {
  name,
  description: longText(10, 500),
  category: z.enum(CATEGORIES),
  unit: text(1, 20),
  farmCents,
  bulk: z.strictObject({ from: whole(5, MAX_ITEMS), farmCents }).nullable(),
  lowStockAt: whole(0, MAX_STOCK),
  image: z.string().regex(/^[a-z-]{2,30}$/, 'Choose a picture from the list'),
  food: z.enum(SOLD_FOODS).nullable(),
  packAmount: whole(1, 50_000).nullable(),
};
const newProductFields = {
  ...productFields,
  bulk: productFields.bulk.default(null),
  image: productFields.image.default('basket'),
  food: productFields.food.default(null),
  packAmount: productFields.packAmount.default(null),
};
const NOT_BOTH = { path: ['packAmount'], message: FOOD_AND_PACK };
export const newProduct = z.strictObject(newProductFields).refine(hasFoodAndPack, NOT_BOTH);
export const newOffer = z.strictObject({ farmId: id, ...newProductFields }).refine(hasFoodAndPack, NOT_BOTH);
/** The version that the farmer saw, so nobody says yes to a price that changed a moment ago. */
const version = whole(1, 1_000_000);
export const acceptOffer = z.strictObject({ version, farmCents: farmCents.optional() });
export const declineOffer = z.strictObject({ version, reason });
/** Whether the food still fits the pack depends on what is saved, so the service looks at both together. */
export const productChange = z
  .strictObject(productFields)
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const stockChange = z.strictObject({
  warehouseId: id,
  change: whole(-MAX_STOCK, MAX_STOCK).refine((value) => value !== 0, 'Enter a number other than 0'),
  reason,
});
export const stockQuery = z.strictObject({
  q: search,
  warehouseId: id.optional(),
  state: z.enum(['low', 'empty']).optional(),
  ...paging(),
});

const productIds = (items) => new Set(items.map((item) => item.productId)).size === items.length;
const goods = (quantity) =>
  list(z.strictObject({ productId: id, quantity }), 1, 50).refine(productIds, 'List each product once');
// The same trucks bring goods from farms and from other warehouses.
const onTheRoad = goods(whole(1, MAX_PER_DELIVERY));
export const farmDelivery = z.strictObject({ warehouseId: id, day, items: onTheRoad });
export const newTransfer = z.strictObject({ fromId: id, toId: id, items: onTheRoad });
/** What somebody counted. Zero is an answer too: the box was empty. The service refuses more than was sent. */
export const receipt = z.strictObject({ items: goods(whole(0, MAX_STOCK)) });
export const transfersQuery = z.strictObject({
  warehouseId: id.optional(),
  status: z.enum(TRANSFER_STATES).optional(),
  kind: z.enum(['farm', 'warehouse']).optional(),
  ...paging(),
});

export const rejection = z.strictObject({ reason });

export const review = z.strictObject({ stars: whole(1, 5), text: longText(0, 500) });

export const shopQuery = z.strictObject({
  q: search,
  category: z.enum(CATEGORIES).optional(),
  farm: id.optional(),
  sort: z.enum(['name', 'price', '-price', 'popular']).default('name'),
  inStock: onlyTrue,
  at: id.optional(),
  ...paging(),
});
export const oneProductQuery = z.strictObject({ at: id.optional() });
export const farmProductsQuery = z.strictObject({
  q: search,
  status: z.enum(PRODUCT_STATES).optional(),
  ...paging(),
});
export const staffPhotosQuery = z.strictObject({ status: z.enum(REVIEW_STATES).optional(), ...paging() });

const lines = list(z.strictObject({ productId: id, quantity: whole(1, MAX_ITEMS) }), 1, 50).refine(
  productIds,
  'Put each product in the basket once',
);
export const quote = z.strictObject({ items: lines, to: z.strictObject(suburb).optional() });
export const newOrder = z.strictObject({
  items: lines,
  address,
  delivery: z.strictObject({ day, window: z.enum(WINDOWS) }),
  // Copied from the quote. Without it the order comes straight from the nearest warehouse, or not at all.
  way: z
    .strictObject({ kind: z.enum(WAY_KINDS), warehouseId: id, fromId: id.nullable() })
    .nullable()
    .default(null),
  reference: text(0, 40).default(''),
  meals: orderMeals,
  // The total that the customer saw. A price that changed meanwhile is asked again, never just charged.
  expectedCents: cents(0, MAX_ORDER_CENTS).optional(),
});
export const payout = z.strictObject({ expectedCents: cents(1, MAX_PAYOUT_CENTS) });
export const idempotencyKey = z.string().regex(/^[\w-]{8,100}$/);
export const pageQuery = z.strictObject(paging());
export const staffOrdersQuery = z.strictObject({
  q: search,
  status: z.enum(ORDER_STATES).optional(),
  day: day.optional(),
  warehouseId: id.optional(),
  waiting: onlyTrue,
  ...paging(),
});
export const summaryQuery = z.strictObject({ warehouseId: id.optional() });
export const orderStep = z.strictObject({ status: z.enum(STAFF_STEPS) });

export const newRun = z.strictObject({
  day,
  window: z.enum(WINDOWS),
  driverId: id,
  vehicleId: id,
  orderIds: list(id, 1, MAX_PLACES).refine(areUnique, 'Choose each order once'),
});
export const runsQuery = z.strictObject({
  day: day.optional(),
  status: z.enum(RUN_STATES).optional(),
  warehouseId: id.optional(),
  ...paging(),
});
export const stopDone = z.strictObject({ stop: whole(0, 1000) });

const vehicleFields = {
  warehouseId: id,
  plate: text(4, 12).toUpperCase(),
  make: text(2, 40),
  model: text(1, 40),
  type: z.enum(VEHICLE_TYPES),
};
export const newVehicle = z.strictObject(vehicleFields);
export const vehicleChange = z
  .strictObject({ ...vehicleFields, status: z.enum(['free', 'off-road']) })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const vehiclesQuery = z.strictObject({
  status: z.enum(['free', 'on-delivery', 'off-road']).optional(),
  warehouseId: id.optional(),
  ...paging(48),
});

const role = z.enum(ROLES);
export const newUser = z.strictObject({
  name,
  email,
  password: newPassword,
  role,
  phone: phoneOrEmpty.default(''),
});
export const userChange = z
  .strictObject({ name, phone: phoneOrEmpty, role, active: z.boolean() })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const usersQuery = z.strictObject({ q: search, role: role.optional(), ...paging() });

export const calendarQuery = z.strictObject({
  from: day.optional(),
  to: day.optional(),
  warehouseId: id.optional(),
});
export const reportQuery = z.strictObject({ from: day.optional(), to: day.optional() });
