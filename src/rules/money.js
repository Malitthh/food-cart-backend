// Every amount is a whole number of cents, so sums never pick up rounding errors.

export const DELIVERY_CENTS = 350_00;
export const FREE_DELIVERY_FROM_CENTS = 5_000_00;

/** @param {number} goodsCents */
export function deliveryFor(goodsCents) {
  if (goodsCents === 0 || goodsCents >= FREE_DELIVERY_FROM_CENTS) return 0;
  return DELIVERY_CENTS;
}

/** @param {{ priceCents: number, quantity: number }[]} lines */
export function totalsFor(lines) {
  const goodsCents = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const deliveryCents = deliveryFor(goodsCents);
  return { goodsCents, deliveryCents, totalCents: goodsCents + deliveryCents };
}
