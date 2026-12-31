import { isDeepStrictEqual } from 'node:util';

export const PRODUCT_STATES = Object.freeze(['draft', 'approved', 'rejected']);
export const CATEGORIES = Object.freeze([
  'fruit',
  'vegetables',
  'berries',
  'fish',
  'meat',
  'dairy-eggs',
  'grains-flour',
  'spices',
]);
export const MAX_STOCK = 100_000;

/** The label needs the food, and a recipe needs the size of the pack. One without the other helps nobody. */
export const hasFoodAndPack = ({ food = null, packAmount = null }) =>
  food === null ? packAmount === null : packAmount > 0;
export const FOOD_AND_PACK = 'Choose the food and how much is in one pack';

// These decide what the customer gets for the money and what the label says, so staff must look again.
const NEEDS_NEW_APPROVAL = ['name', 'unit', 'farmCents', 'bulk', 'food', 'packAmount'];

/** The status of a product after its farmer edits it. */
export function statusAfterEdit(product, changes) {
  if (product.status !== 'approved') return 'draft';
  const changed = NEEDS_NEW_APPROVAL.some(
    (key) => key in changes && !isDeepStrictEqual(changes[key], product[key]),
  );
  return changed ? 'draft' : 'approved';
}
