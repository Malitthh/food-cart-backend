export const ROLES = Object.freeze(['customer', 'supplier', 'employee', 'admin']);
const STAFF = ['employee', 'admin'];

/**
 * Who may do what: the only place that decides it. Every route names one of these permissions,
 * and a test compares this list with the table in the README.
 */
export const ACCESS = Object.freeze({
  'profile:own': ROLES,
  'order:buy': ['customer'],
  'product:own': ['supplier'],
  'product:review': STAFF,
  'order:manage': STAFF,
  'vehicle:manage': STAFF,
  'report:sales': ['admin'],
  'user:manage': ['admin'],
});

/** A route that needs no login says so in words, so a forgotten permission cannot look the same. */
export const PUBLIC = 'public';

/** @param {string} role @param {string} permission */
export function mayUse(role, permission) {
  return ACCESS[permission]?.includes(role) ?? false;
}
