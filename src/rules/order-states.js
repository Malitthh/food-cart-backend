export const ORDER_STATES = Object.freeze(['pending', 'processing', 'shipped', 'delivered', 'cancelled']);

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
