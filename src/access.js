export const ROLES = Object.freeze(['customer', 'restaurant', 'farmer', 'store', 'driver', 'admin']);
/** They join with an application. An admin reads it before the account can do anything. */
export const APPLICANTS = Object.freeze(['restaurant', 'farmer', 'store', 'driver']);
/** A store works with the same lists as the admin, but sees only its own part: src/services/reach.js. */
const STORE_WORK = ['store', 'admin'];

/**
 * Who may do what: the only place that decides it. Every route names one of these permissions,
 * and a test compares this list with the table in the README.
 */
export const ACCESS = Object.freeze({
  'profile:own': ROLES,
  'calendar:own': ROLES,
  'application:own': APPLICANTS,
  'account:close': ['customer', 'restaurant'],
  'order:buy': ['customer', 'restaurant'],
  'plus:own': ['customer'],
  'business:own': ['restaurant'],
  'farm:own': ['farmer'],
  'earnings:own': ['farmer', 'store', 'driver'],
  'terms:read': ['farmer', 'store', 'admin'],
  'product:own': ['farmer'],
  'run:drive': ['driver'],
  'rating:read': ['store', 'driver', 'admin'],
  'order:manage': STORE_WORK,
  'run:plan': STORE_WORK,
  'stock:manage': STORE_WORK,
  'vehicle:manage': STORE_WORK,
  'application:review': ['admin'],
  'product:review': ['admin'],
  'product:offer': ['admin'],
  'overview:read': ['admin'],
  'report:sales': ['admin'],
  'payout:manage': ['admin'],
  'warehouse:manage': ['admin'],
  'user:manage': ['admin'],
});

/** All that an account can do before an admin has approved it. Leaving is always possible. */
export const WHILE_WAITING = Object.freeze(['profile:own', 'application:own', 'account:close']);

/** A route that needs no login says so in words, so a forgotten permission cannot look the same. */
export const PUBLIC = 'public';

/** @param {string} role @param {string} permission */
export function mayUse(role, permission) {
  return ACCESS[permission]?.includes(role) ?? false;
}

/** The same for an account as it is today. One without a clear "approved" counts as waiting. */
export function mayUseNow({ role, approved }, permission) {
  if (approved === true) return mayUse(role, permission);
  return APPLICANTS.includes(role) && WHILE_WAITING.includes(permission);
}
