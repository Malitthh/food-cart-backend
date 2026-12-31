export const ORDER_STATES = Object.freeze(['pending', 'processing', 'shipped', 'delivered', 'cancelled']);

export const RUN_STATES = Object.freeze(['planned', 'driving', 'done']);
/** Goods that come to a warehouse, from a farm or from another warehouse. */
export const TRANSFER_STATES = Object.freeze(['planned', 'on-the-way', 'received', 'cancelled']);
/** Staff accept or cancel. The other steps happen on the road, so only the driver can make them. */
export const STAFF_STEPS = Object.freeze(['processing', 'cancelled']);

// The whole life of an order. A step that is not listed here is refused.
const NEXT = Object.freeze({
  pending: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
});

/** @param {string} from @param {string} to */
export function canMove(from, to) {
  return NEXT[from]?.includes(to) ?? false;
}
