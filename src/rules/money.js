// Every amount is a whole number of Australian cents, so sums never pick up rounding errors.

/** What a home pays for the way. Nobody else may write these numbers down: the screens read them from the API. */
export const DELIVERY = Object.freeze({
  startCents: 4_90,
  startKm: 10,
  kmCents: 8,
  freeFromCents: 80_00,
  freeKm: 50,
});
/** A membership for homes that order often and small. */
export const PLUS = Object.freeze({ cents: 9_90, days: 30, freeFromCents: 40_00 });
export const TRANSFER = Object.freeze({ startCents: 2_00, kmCents: 2 });
/** Farmers who sell a lot get a part of our share back with their payout. */
export const BONUS = Object.freeze({ percent: 5, aboveCents: 1_000_00 });

// Far above the dearest basket, and above what a farm can earn between two payouts. Beyond it is a mistake.
export const MAX_ORDER_CENTS = 10_000_000_00;
export const MAX_PAYOUT_CENTS = 100_000_000_00;

export const freeFrom = (plus) => (plus ? PLUS.freeFromCents : DELIVERY.freeFromCents);

/** @param {number} goodsCents @param {{ km: number, plus?: boolean }} way */
export function deliveryFor(goodsCents, { km, plus = false }) {
  const { startCents, startKm, kmCents, freeKm } = DELIVERY;
  if (goodsCents === 0) return 0;
  if (goodsCents >= freeFrom(plus)) return Math.max(0, km - freeKm) * kmCents;
  return startCents + Math.max(0, km - startKm) * kmCents;
}

/** Moving missing goods to the nearest warehouse. @param {number | null} km null when nothing has to move */
export const transferFor = (km) => (km === null ? 0 : TRANSFER.startCents + km * TRANSFER.kmCents);

export const bonusFor = (earnedCents) =>
  Math.round((Math.max(0, earnedCents - BONUS.aboveCents) * BONUS.percent) / 100);

const sum = (lines, key) => lines.reduce((total, line) => total + line[key] * line.quantity, 0);

/** @param {{ priceCents: number, farmCents: number, quantity: number }[]} lines */
export const goodsOf = (lines) => ({
  goodsCents: sum(lines, 'priceCents'),
  farmersCents: sum(lines, 'farmCents'),
});

/**
 * @param {number} goodsCents
 * @param {{ km: number, transferKm: number | null, plus?: boolean, plusCents?: number }} way
 */
export function totalsFor(goodsCents, { km, transferKm, plus, plusCents = 0 }) {
  const deliveryCents = deliveryFor(goodsCents, { km, plus });
  const transferCents = transferFor(transferKm);
  return {
    deliveryCents,
    transferCents,
    plusCents,
    totalCents: goodsCents + deliveryCents + transferCents + plusCents,
  };
}
