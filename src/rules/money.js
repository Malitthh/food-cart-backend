import { LONGEST_KM } from './route.js';

// Every amount is a whole number of Australian cents, so sums never pick up rounding errors.

/**
 * What a buyer pays for the way. Nobody else may write these numbers down: the screens read them from the API.
 * Homes get food only from a store that is near. Further away it takes a large order from a restaurant.
 */
export const DELIVERY = Object.freeze({
  startCents: 4_90,
  nearKm: 20,
  kmCents: 1_00,
  freeFromCents: 80_00,
  farFromCents: 300_00,
  farKm: LONGEST_KM,
});
/** What a store gets for keeping and packing the food, in percent of what the buyer pays for it. */
export const STORE_PERCENT = Object.freeze({ normal: 10, bulk: 5 });
/** A membership for homes that order often and small. */
export const PLUS = Object.freeze({ cents: 9_90, days: 30, freeFromCents: 40_00 });
export const TRANSFER = Object.freeze({ startCents: 2_00, kmCents: 2 });
/** Farmers who sell a lot get a part of our share back with their payout. */
export const BONUS = Object.freeze({ percent: 2, aboveCents: 1_000_00 });

/** Who gets a part of each order. */
export const PAYEES = Object.freeze(['farm', 'store', 'driver']);

// Far above the dearest basket, and above what a farm can earn between two payouts. Beyond it is a mistake.
export const MAX_ORDER_CENTS = 10_000_000_00;
export const MAX_PAYOUT_CENTS = 100_000_000_00;

export const freeFrom = (plus) => (plus ? PLUS.freeFromCents : DELIVERY.freeFromCents);

/** @param {number} goodsCents @param {{ km: number, plus?: boolean }} way */
export function deliveryFor(goodsCents, { km, plus = false }) {
  if (goodsCents === 0) return 0;
  return driverFor(km) - (goodsCents >= freeFrom(plus) ? DELIVERY.startCents : 0);
}

/** The whole fee is for the driver, also when the buyer does not pay it: then it comes from our part. */
export const driverFor = (km) => DELIVERY.startCents + Math.max(0, km - DELIVERY.nearKm) * DELIVERY.kmCents;

/** How far a store brings this order. @param {{ role?: string } | null | undefined} buyer */
export const reachFor = (buyer, goodsCents) =>
  buyer?.role === 'restaurant' && goodsCents >= DELIVERY.farFromCents ? DELIVERY.farKm : DELIVERY.nearKm;

/** Moving missing goods to the nearest warehouse. @param {number | null} km null when nothing has to move */
export const transferFor = (km) => (km === null ? 0 : TRANSFER.startCents + km * TRANSFER.kmCents);

export const bonusFor = (earnedCents) =>
  Math.round((Math.max(0, earnedCents - BONUS.aboveCents) * BONUS.percent) / 100);

const sum = (lines, key) => lines.reduce((total, line) => total + line[key] * line.quantity, 0);

const percentOf = (lines, percent) => Math.round((sum(lines, 'priceCents') * percent) / 100);

/**
 * What the food costs, and who gets how much of that. What is left over stays with Freshbee.
 * @param {{ priceCents: number, farmCents: number, quantity: number, bulk?: boolean }[]} lines
 */
export const goodsOf = (lines) => ({
  goodsCents: sum(lines, 'priceCents'),
  farmersCents: sum(lines, 'farmCents'),
  storeCents:
    percentOf(
      lines.filter(({ bulk }) => !bulk),
      STORE_PERCENT.normal,
    ) +
    percentOf(
      lines.filter(({ bulk }) => bulk),
      STORE_PERCENT.bulk,
    ),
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
