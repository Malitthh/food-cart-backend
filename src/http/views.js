import { mayUse } from '../access.js';
import { FOODS, labelOf } from '../rules/foods.js';
import { shownRating } from '../rules/ratings.js';
import { PLACES_IN, SHOWN_STOCK } from '../rules/space.js';

// What leaves the server. Fields are listed one by one, so a new secret field stays inside by default.

export const idAndName = ({ id, name }) => ({ id: String(id), name });
export const placeView = ({ id, name, town }) => ({ id: String(id), name, town });

export const userView = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  approved: user.approved,
  phone: user.phone,
  address: user.address,
  plus: { active: user.plus.active, until: user.plus.until && user.plus.until.toISOString() },
  active: user.active,
  createdAt: user.createdAt.toISOString(),
});

/** For admins, who look for a farm or a restaurant by its name. */
export const memberView = (user) => ({ ...userView(user), partner: user.partner ?? null });

const offerView = (bulk) => bulk && { from: bulk.from, priceCents: bulk.priceCents };

/** For the shop: ten in stock means "ten or more". */
export const productView = (product) => ({
  id: String(product._id),
  name: product.name,
  description: product.description,
  category: product.category,
  unit: product.unit,
  food: product.food,
  packAmount: product.packAmount,
  contains: product.food ? FOODS[product.food].contains : null,
  nutrition: labelOf(product.food),
  priceCents: product.priceCents,
  bulk: offerView(product.bulk),
  stock: Math.min(product.stock, SHOWN_STOCK),
  here: product.here === undefined ? null : Math.min(product.here, SHOWN_STOCK),
  image: product.image,
  // The photos of a farm that is switched off are hidden, and then the picture from the list stands in.
  photoId: product.photoId && !product.farmIsOff ? String(product.photoId) : null,
  status: product.status,
  farm: product.farm,
  rating: {
    average: product.ratingCount > 0 ? Number((product.ratingSum / product.ratingCount).toFixed(1)) : null,
    count: product.ratingCount,
  },
});

const newPhotoView = (photo) =>
  photo && {
    id: String(photo._id),
    status: photo.status,
    rejectionReason: photo.rejectionReason,
    createdAt: photo.createdAt.toISOString(),
  };

/** A farm deals with Freshbee. Which of our people wrote the offer is between us. */
const proposalView = (offer, reader) =>
  offer && {
    by: mayUse(reader?.role, 'product:offer') ? { name: offer.by.name } : null,
    at: offer.at.toISOString(),
    version: offer.version,
  };

/** For the farmer and staff only: the shop must not show what the farmer gets. */
export const productInsideView = (product, reader) => ({
  ...productView(product),
  stock: product.stock,
  here: product.here ?? null,
  farmCents: product.farmCents,
  bulk: product.bulk && { ...offerView(product.bulk), farmCents: product.bulk.farmCents },
  lowStockAt: product.lowStockAt,
  sold: product.sold,
  rejectionReason: product.rejectionReason,
  photoId: product.photoId ? String(product.photoId) : null,
  newPhoto: newPhotoView(product.newPhoto),
  offer: proposalView(product.offer ?? null, reader),
  createdAt: product.createdAt.toISOString(),
});

export const lineView = (line) => ({
  productId: String(line.productId),
  name: line.name,
  unit: line.unit,
  image: line.image,
  photoId: line.photoId ? String(line.photoId) : null,
  farm: idAndName(line.farm),
  priceCents: line.priceCents,
  normalCents: line.normalCents,
  bulk: line.bulk,
  quantity: line.quantity,
  lineCents: line.lineCents,
});

export const orderView = (order) => ({
  id: String(order._id),
  number: order.number,
  customer: { id: String(order.customer.id), name: order.customer.name, email: order.customer.email },
  business: order.business && { name: order.business.name, abn: order.business.abn },
  reference: order.reference,
  meals: order.meals.map(({ recipeId, name, meal, people, portion }) => {
    return { recipeId, name, meal, people, portion };
  }),
  items: order.items.map(lineView),
  warehouse: { ...placeView(order.warehouse), lat: order.warehouse.lat, lng: order.warehouse.lng },
  km: order.km,
  from: order.from && placeView(order.from),
  readyDay: order.readyDay,
  arrived: order.arrived,
  places: order.places,
  goodsCents: order.goodsCents,
  deliveryCents: order.deliveryCents,
  transferCents: order.transferCents,
  plusCents: order.plusCents,
  totalCents: order.totalCents,
  address: order.address,
  delivery: order.delivery,
  status: order.status,
  onRun: order.runId !== null,
  trip: order.trip ?? null,
  history: order.history.map(({ status, at, by }) => ({
    status,
    at: at.toISOString(),
    by: { name: by.name, role: by.role },
  })),
  createdAt: order.createdAt.toISOString(),
});

/** For a store: who gets it and where, because it packs the box. The email is between the customer and us. */
export const storeOrderView = (order, reader) => {
  const view = orderView(order);
  return reader.role === 'admin' ? view : { ...view, customer: { ...view.customer, email: null } };
};

/** For the buyer. Who of our people did a step is between us; what they did is not. */
export const ownOrderView = (order) => {
  const view = orderView(order);
  const isOwn = ({ role }) => role === 'customer' || role === 'restaurant';
  const history = view.history.map((step) => ({
    ...step,
    by: { ...step.by, name: isOwn(step.by) ? step.by.name : null },
  }));
  return { ...view, history };
};

export const reviewView = (review) => ({
  id: String(review._id),
  stars: review.stars,
  text: review.text,
  author: review.author,
  at: review.at.toISOString(),
});

export const ownReviewView = ({ allowed, review }) => ({ allowed, review: review && reviewView(review) });

const withSimilarView = ({ similar, ...line }) => ({
  ...line,
  similar: similar.map(({ productId, name, unit, image, photoId, priceCents, normalCents }) => ({
    productId: String(productId),
    ...{ name, unit, image, priceCents, normalCents },
    photoId: photoId ? String(photoId) : null,
  })),
});

/** The parts of the price that only Freshbee and its partners know stay inside. */
export const quoteView = (quote) => ({
  items: quote.items.map((line) => ({ ...lineView(line), offer: offerView(line.offer) })),
  goodsCents: quote.goodsCents,
  plusCents: quote.plusCents,
  freeFromCents: quote.freeFromCents,
  nearKm: quote.nearKm,
  farFromCents: quote.farFromCents,
  warehouse: quote.warehouse && { ...placeView(quote.warehouse), km: quote.warehouse.km },
  problem: quote.problem,
  missing: quote.missing.map(withSimilarView),
  problems: quote.problems.map(withSimilarView),
  ways: quote.ways.map((way) => ({
    kind: way.kind,
    warehouse: placeView(way.warehouse),
    from: way.from && placeView(way.from),
    km: way.km,
    transferKm: way.transferKm,
    deliveryCents: way.deliveryCents,
    transferCents: way.transferCents,
    totalCents: way.totalCents,
    days: way.days,
  })),
});

export const payoutView = ({ _id, at, cents, bonusCents, orders }) => ({
  id: String(_id),
  at: at.toISOString(),
  cents,
  bonusCents,
  orders,
});

export const earningsView = ({ sales, payouts, ...sums }) => ({
  ...sums,
  sales: sales.map(({ orderNumber, at, cents, payoutId }) => ({
    orderNumber,
    at: at.toISOString(),
    cents,
    paid: payoutId !== null,
  })),
  payouts: payouts.map(payoutView),
});

export const vehicleView = (vehicle) => ({
  id: String(vehicle._id),
  warehouse: vehicle.warehouse && { id: String(vehicle.warehouse._id), name: vehicle.warehouse.name },
  driver: vehicle.driver && { id: String(vehicle.driver._id), name: vehicle.driver.name },
  plate: vehicle.plate,
  make: vehicle.make,
  model: vehicle.model,
  type: vehicle.type,
  places: PLACES_IN[vehicle.type],
  status: vehicle.status,
});

export const warehouseView = (warehouse) => ({
  id: String(warehouse._id),
  name: warehouse.name,
  town: warehouse.town,
  postalCode: warehouse.postalCode,
  lat: warehouse.lat,
  lng: warehouse.lng,
  rating: shownRating(warehouse),
});

export const nearestView = ({ warehouse, km, delivers }) => ({
  warehouse: warehouseView(warehouse),
  km,
  delivers,
});

export const warehouseInsideView = (warehouse) => ({
  ...warehouseView(warehouse),
  line1: warehouse.line1,
  phone: warehouse.phone,
  active: warehouse.active,
});

export const warehouseWatchView = (warehouse) => ({
  ...warehouseInsideView(warehouse),
  products: warehouse.products,
  units: warehouse.units,
  low: warehouse.low,
  empty: warehouse.empty,
  orders: warehouse.orders,
  coming: warehouse.coming,
  leaving: warehouse.leaving,
});

export const shelfView = ({ product, warehouse, quantity, lowStockAt, askedAt, coming }) => ({
  product: {
    id: String(product._id),
    name: product.name,
    unit: product.unit,
    image: product.image,
    category: product.category,
  },
  warehouse: { id: String(warehouse._id), name: warehouse.name },
  quantity,
  lowStockAt,
  askedAt: askedAt ? askedAt.toISOString() : null,
  coming,
});

export const transferView = (transfer) => ({
  id: String(transfer._id),
  number: transfer.number,
  from: { kind: transfer.from.kind, ...placeView(transfer.from) },
  to: placeView(transfer.to),
  km: transfer.km,
  day: transfer.day,
  items: transfer.items.map(({ productId, name, unit, quantity, received }) => ({
    productId: String(productId),
    name,
    unit,
    quantity,
    received: received ?? null,
  })),
  status: transfer.status,
  order: transfer.order && { id: String(transfer.order.id), number: transfer.order.number },
  createdAt: transfer.createdAt.toISOString(),
});
