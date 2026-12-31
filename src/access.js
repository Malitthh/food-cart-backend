export const ROLES = Object.freeze(['customer', 'restaurant', 'farmer', 'driver', 'employee', 'admin']);
const STAFF = ['employee', 'admin'];

/**
 * Who may do what: the only place that decides it. Every route names one of these permissions,
 * and a test compares this list with the table in the README.
 */
export const ACCESS = Object.freeze({
  'profile:own': ROLES,
  'calendar:own': ROLES,
  'account:close': ['customer', 'restaurant'],
  'order:buy': ['customer', 'restaurant'],
  'plus:own': ['customer'],
  'business:own': ['restaurant'],
  'farm:own': ['farmer'],
  'terms:read': ['farmer', 'employee', 'admin'],
  'product:own': ['farmer'],
  'run:drive': ['driver'],
  'product:review': STAFF,
  'product:offer': STAFF,
  'order:manage': STAFF,
  'run:plan': STAFF,
  'stock:manage': STAFF,
  'vehicle:manage': STAFF,
  'report:sales': ['admin'],
  'payout:manage': ['admin'],
  'warehouse:manage': ['admin'],
  'user:manage': ['admin'],
});

/** A route that needs no login says so in words, so a forgotten permission cannot look the same. */
export const PUBLIC = 'public';

/** @param {string} role @param {string} permission */
export function mayUse(role, permission) {
  return ACCESS[permission]?.includes(role) ?? false;
}
