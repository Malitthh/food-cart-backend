import { z } from 'zod';
import { ROLES } from '../access.js';
import { WINDOWS } from '../rules/delivery.js';
import { ORDER_STATES } from '../rules/order-states.js';
import { CATEGORIES, MAX_STOCK, PRODUCT_STATES } from '../rules/products.js';

const LIMIT_TEXT = {
  string: (limit, word) => `Use at ${word} ${limit} characters`,
  array: (limit, word) => `Add at ${word} ${limit}`,
};

/** Plain messages for the mistakes a person makes. A message given on a field wins over these. */
function plainMessage(issue) {
  if (issue.code === 'invalid_type')
    return issue.input === undefined
      ? 'This is required'
      : `Must be ${issue.expected === 'int' ? 'a whole number' : `of the type ${issue.expected}`}`;
  if (issue.code === 'invalid_value') return `Must be one of: ${issue.values.join(', ')}`;
  if (issue.code !== 'too_small' && issue.code !== 'too_big') return undefined;
  const [limit, word, side] =
    issue.code === 'too_small' ? [issue.minimum, 'least', 'or more'] : [issue.maximum, 'most', 'or less'];
  return LIMIT_TEXT[issue.origin]?.(limit, word) ?? `Must be ${limit} ${side}`;
}
z.config({ customError: plainMessage });

// Strict objects refuse unknown fields. That stops `role` at sign-up, prices in a basket and `{ "$gt": "" }` alike.

const text = (min, max) => z.string().trim().min(min).max(max);
const name = text(3, 60);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
const PHONE_HELP = 'Enter a phone number with 9 to 15 digits';
const phone = z
  .string()
  .trim()
  .regex(/^\+?\d(?:[ -]?\d){8,14}$/, PHONE_HELP);
const phoneOrEmpty = z
  .string()
  .trim()
  .regex(/^(?:\+?\d(?:[ -]?\d){8,14})?$/, PHONE_HELP);
const reason = text(3, 200);
const day = z.iso.date('Use a date like 2026-01-31');
export const id = z.string().regex(/^[0-9a-f]{24}$/, 'This is not an id');

// Counted in bytes: a sign like "€" needs three, and the limit protects the hashing work.
const byteLength = (value) => Buffer.byteLength(value, 'utf8');
const newPassword = z
  .string()
  .refine((value) => byteLength(value) >= 8 && byteLength(value) <= 72, 'Use 8 to 72 characters')
  .meta({ minLength: 8, maxLength: 72 });

const address = z.strictObject({
  name,
  phone,
  line1: text(3, 100),
  line2: text(0, 100),
  city: text(2, 60),
  postalCode: z.string().regex(/^\d{4}$/, 'Enter the 4 digits of the postcode'),
});

const atLeastOneField = (value) => Object.keys(value).length > 0;
const NOTHING_TO_CHANGE = { message: 'Send at least one field to change' };

// A query string is always text, so numbers there are read from digits only.
const numberInQuery = (max) =>
  z
    .string()
    .regex(/^\d{1,6}$/, 'Must be a whole number')
    .transform(Number)
    .pipe(z.number().min(1).max(max));
const paging = (pageSize = 12) => ({
  page: numberInQuery(100_000).default(1),
  pageSize: numberInQuery(48).default(pageSize),
});
const search = z.string().trim().max(100).optional();
const onlyTrue = z
  .literal('true')
  .transform(() => true)
  .optional();

export const signup = z.strictObject({ name, email, password: newPassword });
export const login = z.strictObject({ email, password: z.string().min(1).max(200) });
export const profile = z
  .strictObject({ name, phone: phoneOrEmpty, address: address.nullable() })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const passwordChange = z.strictObject({ current: z.string().min(1).max(200), next: newPassword });

const priceCents = z.int().min(1_00).max(1_000_000_00);
const productFields = {
  name,
  description: text(10, 500),
  category: z.enum(CATEGORIES),
  unit: text(1, 20),
  priceCents,
  costCents: z.int().min(0).max(1_000_000_00),
  lowStockAt: z.int().min(0).max(MAX_STOCK),
  image: z.string().regex(/^[a-z-]{2,30}$/, 'Choose a picture from the list'),
};
export const newProduct = z.strictObject({
  ...productFields,
  image: productFields.image.default('basket'),
  stock: z.int().min(0).max(MAX_STOCK),
});
export const productChange = z
  .strictObject(productFields)
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const stockChange = z.strictObject({
  change: z
    .int()
    .min(-MAX_STOCK)
    .max(MAX_STOCK)
    .refine((value) => value !== 0, 'Enter a number other than 0'),
  reason,
});
export const rejection = z.strictObject({ reason });

export const review = z.strictObject({ stars: z.int().min(1).max(5), text: text(0, 500) });

export const shopQuery = z.strictObject({
  q: search,
  category: z.enum(CATEGORIES).optional(),
  sort: z.enum(['name', 'price', '-price', 'popular']).default('name'),
  inStock: onlyTrue,
  ...paging(),
});
export const supplierProductsQuery = z.strictObject({
  q: search,
  status: z.enum(PRODUCT_STATES).optional(),
  ...paging(),
});
export const staffProductsQuery = supplierProductsQuery.extend({ lowStock: onlyTrue });

const lines = z
  .array(z.strictObject({ productId: id, quantity: z.int().min(1).max(50) }))
  .min(1)
  .max(50)
  .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, {
    message: 'Put each product in the basket once',
  });
export const quote = z.strictObject({ items: lines });
export const newOrder = z.strictObject({
  items: lines,
  address,
  delivery: z.strictObject({ day, window: z.enum(WINDOWS) }),
});
export const idempotencyKey = z.string().regex(/^[\w-]{8,100}$/);
export const pageQuery = z.strictObject(paging());
export const staffOrdersQuery = z.strictObject({
  q: search,
  status: z.enum(ORDER_STATES).optional(),
  day: day.optional(),
  ...paging(),
});
export const orderStep = z
  .strictObject({ status: z.enum(ORDER_STATES), vehicleId: id.optional() })
  .refine((step) => step.status !== 'shipped' || step.vehicleId !== undefined, {
    path: ['vehicleId'],
    message: 'Choose a vehicle for the delivery',
  })
  .refine((step) => step.status === 'shipped' || step.vehicleId === undefined, {
    path: ['vehicleId'],
    message: 'Only a shipped order takes a vehicle',
  });

const vehicleFields = {
  plate: text(4, 12).toUpperCase(),
  make: text(2, 40),
  model: text(1, 40),
  type: z.enum(['bike', 'van', 'lorry']),
};
export const newVehicle = z.strictObject(vehicleFields);
export const vehicleChange = z
  .strictObject({ ...vehicleFields, status: z.enum(['free', 'off-road']) })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const vehiclesQuery = z.strictObject({
  status: z.enum(['free', 'on-delivery', 'off-road']).optional(),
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

export const reportQuery = z.strictObject({ from: day.optional(), to: day.optional() });
