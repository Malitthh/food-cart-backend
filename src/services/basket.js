import { AppError, invalidField } from '../errors.js';
import { DELIVERY, goodsOf, reachFor } from '../rules/money.js';
import { priceFor } from '../rules/prices.js';
import { nearestFirst } from '../rules/route.js';
import { MAX_ITEMS, itemsIn, maxPerLine } from '../rules/space.js';
import { findWays } from '../rules/ways.js';
import { findSimilar } from './similar.js';
import { toPlace } from './warehouses.js';

/** A copy of the product as it is now. Later price changes must not touch old orders. */
function toLine(product, quantity, buyer, farms) {
  const price = priceFor(product, quantity, buyer);
  const id = String(product.farmId);
  return {
    productId: product._id,
    name: product.name,
    unit: product.unit,
    image: product.image,
    category: product.category,
    farm: { id, name: farms.get(id).name },
    ...price,
    quantity,
    lineCents: price.priceCents * quantity,
  };
}

export function checkQuantities(buyer, items) {
  const most = maxPerLine(buyer);
  if (items.some(({ quantity }) => quantity > most)) {
    throw invalidField('items', `You can order at most ${most} of one product`);
  }
  if (itemsIn(items) > MAX_ITEMS)
    throw invalidField('items', `One order can have at most ${MAX_ITEMS} items`);
}

const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));
const sameWay = (way, wanted) =>
  way.kind === wanted.kind &&
  way.warehouse.id === wanted.warehouseId &&
  (way.from?.id ?? null) === wanted.fromId;

/** Everything we know about a basket before anybody buys it: products, prices, and the ways to bring it. */
export async function readBasket({ store, shelves }, items, home, buyer) {
  const ids = items.map(({ productId }) => productId);
  const products = byId(await store.products.find({ _id: { $in: ids }, status: 'approved' }));
  const farmIds = [...new Set([...products.values()].map(({ farmId }) => String(farmId)))];
  const farms = byId(await store.farms.find({ _id: { $in: farmIds } }));
  const open = await store.warehouses.find({ active: true });
  const warehouses = open.map((row) => ({ ...toPlace(row), lat: row.lat, lng: row.lng }));
  const stockOf = await shelves.read(ids);
  const known = items.filter(({ productId }) => products.has(productId));
  const lines = known.map(({ productId, quantity }) => {
    const product = products.get(productId);
    return { ...toLine(product, quantity, buyer, farms), offer: product.bulk };
  });
  const goods = goodsOf(lines);
  const reachKm = reachFor(buyer, goods.goodsCents);
  const found = home
    ? findWays(known, warehouses, home, stockOf, reachKm)
    : { nearest: null, missing: [], ways: [] };

  const nameOf = (productId) => products.get(productId)?.name ?? 'This product';
  /** The most that one warehouse has. Goods from three buildings never become one order. */
  const most = (productId) =>
    products.has(productId) ? Math.max(0, ...warehouses.map(({ id }) => stockOf(id, productId))) : 0;
  /** Ends at what this buyer may order, like the stock in the shop. */
  const problem = (productId) => ({
    productId,
    name: nameOf(productId),
    code: products.has(productId) ? 'OUT_OF_STOCK' : 'NOT_FOR_SALE',
    available: Math.min(most(productId), maxPerLine(buyer)),
  });

  const gone = items.filter(({ productId }) => !products.has(productId));
  const missingHere = () =>
    found.missing.map(({ productId, quantity }) => {
      const wanted = items.find((item) => item.productId === productId).quantity;
      return { productId, name: nameOf(productId), wanted, here: wanted - quantity };
    });
  function problems() {
    const nobodyHas = found.ways.length === 0 && found.nearest ? found.missing : [];
    const short = home ? nobodyHas : known.filter(({ productId, quantity }) => most(productId) < quantity);
    return [...gone, ...short].map(({ productId }) => problem(productId));
  }

  /** Why nobody comes to this home. A restaurant further away only has to order more. */
  function tooFar() {
    if (!home || found.nearest) return null;
    const [nearest] = nearestFirst(warehouses, home);
    const isReachable = buyer?.role === 'restaurant' && nearest?.km <= DELIVERY.farKm;
    return isReachable ? 'TOO_SMALL_FOR_FAR' : 'TOO_FAR';
  }
  const noDelivery = () =>
    new AppError(
      'NO_DELIVERY',
      tooFar() === 'TOO_FAR'
        ? 'No store is near enough to this address.'
        : `The next store is far away. It comes for orders from $${DELIVERY.farFromCents / 100}.`,
    );

  return {
    ...found,
    lines,
    goods,
    tooFar,
    /** What the nearest store lacks and what nobody can bring, each with similar food that is on the shelf here. */
    async gaps() {
      const similar = await findSimilar({
        ...{ store, stockOf: shelves.read, buyer, warehouseId: found.nearest?.id },
        wanted: items.filter(({ productId }) => found.missing.some((one) => one.productId === productId)),
        products,
        taken: ids,
      });
      const withSimilar = (line) => ({ ...line, similar: similar.get(line.productId) ?? [] });
      return { missing: missingHere().map(withSimilar), problems: problems().map(withSimilar) };
    },
    /** The way the customer chose, or the normal one. Refuses what is not possible at this moment. */
    choose(wanted) {
      if (!found.nearest) throw noDelivery();
      const [first] = found.ways;
      if (gone.length > 0 || !first || ((wanted?.kind ?? 'near') === 'near' && first.kind !== 'near')) {
        throw this.shortage([...gone, ...found.missing].map(({ productId }) => productId));
      }
      if (!wanted) return first;
      const way = found.ways.find((option) => sameWay(option, wanted));
      if (!way) throw wayChanged();
      return way;
    },
    /** `available` is what the nearest warehouse has: that is where a straight order comes from. */
    shortage: (productIds) =>
      new AppError('OUT_OF_STOCK', 'Your nearest store does not have all of this.', {
        items: productIds.map((productId) => ({
          productId,
          name: nameOf(productId),
          available: products.has(productId) ? stockOf(found.nearest.id, productId) : 0,
        })),
      }),
  };
}

export const wayChanged = () =>
  new AppError('WAY_CHANGED', 'The stock changed a moment ago. Look at the new choices.');

/** Which shelf gives how much. A transfer brings only what the nearest warehouse lacks. */
export function splitItems(items, way, missing) {
  if (way.kind !== 'transfer') return { fromHere: items, fromThere: [] };
  const lacking = new Map(missing.map(({ productId, quantity }) => [productId, quantity]));
  const fromHere = items
    .map(({ productId, quantity }) => ({ productId, quantity: quantity - (lacking.get(productId) ?? 0) }))
    .filter(({ quantity }) => quantity > 0);
  return { fromHere, fromThere: missing };
}
