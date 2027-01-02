import { AppError, notFound } from '../errors.js';

/**
 * How far a person can see. A store has one building, and its lists never leave it.
 * An admin has no building and sees all of them. Every list for stores must ask here.
 * @returns {string | null} the id of the only building, or null for all
 */
export function ownBuilding(user) {
  if (user.role === 'admin') return null;
  if (user.role === 'store' && user.warehouseId) return String(user.warehouseId);
  throw new AppError('FORBIDDEN', 'Your account may not do this.');
}

/** The building of a list: what was asked for, unless this person has only one. */
export const buildingFor = (user, asked) => ownBuilding(user) ?? asked;

/** Something of another store looks the same as something that does not exist. */
export function refuseForeign(user, warehouseId, what) {
  const own = ownBuilding(user);
  if (own && own !== String(warehouseId)) throw notFound(what);
}
