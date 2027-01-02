import { isDeepStrictEqual } from 'node:util';

/** What staff look at: products of farmers, and all photos. */
export const REVIEW_STATES = Object.freeze(['draft', 'approved', 'rejected']);
/** What Freshbee proposed to a farm: it waits for the farmer, or the farmer said no. */
export const OFFER_STATES = Object.freeze(['offered', 'declined']);
export const PRODUCT_STATES = Object.freeze([...REVIEW_STATES, ...OFFER_STATES]);
export const CATEGORIES = Object.freeze([
  'fruit',
  'vegetables',
  'berries',
  'fish',
  'meat',
  'dairy-eggs',
  'grains-flour',
  'spices',
  'honey-nuts',
]);
/** What fits on one shelf. */
export const MAX_STOCK = 100_000;
/** Of one product, at once. More is nearly always a typing mistake, and a real one goes in steps. */
export const MAX_CORRECTION = 2_000;

/** The label needs the food, and a recipe needs the size of the pack. One without the other helps nobody. */
export const hasFoodAndPack = ({ food = null, packAmount = null }) =>
  food === null ? packAmount === null : packAmount > 0;
export const FOOD_AND_PACK = 'Choose the food and how much is in one pack';

export const isOffer = ({ status }) => OFFER_STATES.includes(status);
/** Who proposed it and when. The version grows with every change, so a yes belongs to one version only. */
export const nextOffer = (offer, staff, at) => ({
  by: { id: staff._id, name: staff.name },
  at,
  version: (offer?.version ?? 0) + 1,
});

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
