// The farmer names the price. Buttercup adds its share, and nobody else can set what the customer pays.
export const SHARE_PERCENT = 20;
export const BULK_SHARE_PERCENT = 10;

/** Up to the next 5 cents. In whole numbers, because 1.1 * 300 is a little more than 330. */
const withShare = (farmCents, percent) => Math.ceil((farmCents * (100 + percent)) / 500) * 5;

export const shopPrice = (farmCents) => withShare(farmCents, SHARE_PERCENT);

/** The offer for restaurants, or null. @param {{ from: number, farmCents: number } | null} offer */
export const bulkOffer = (offer) =>
  offer && {
    from: offer.from,
    farmCents: offer.farmCents,
    priceCents: withShare(offer.farmCents, BULK_SHARE_PERCENT),
  };

/** What this buyer pays for one, and what the farmer gets for it. */
export function priceFor(product, quantity, buyer) {
  const mayBuyBulk = buyer?.role === 'restaurant' && buyer.business;
  const isBulk = Boolean(mayBuyBulk && product.bulk && quantity >= product.bulk.from);
  const { priceCents, farmCents } = isBulk ? product.bulk : product;
  return { priceCents, normalCents: product.priceCents, farmCents, bulk: isBulk };
}
