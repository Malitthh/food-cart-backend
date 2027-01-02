import mongoose from 'mongoose';
import { TRANSFER_STATES } from '../rules/order-states.js';
import { CATEGORIES, PRODUCT_STATES } from '../rules/products.js';
import {
  Id,
  Schema,
  amount,
  degree,
  options,
  person,
  place,
  plain,
  text,
  textOrEmpty,
  wholeNumber,
} from './parts.js';

const when = { type: Date, required: true };

const warehouse = new Schema(
  {
    name: { ...text, unique: true },
    phone: text,
    line1: text,
    town: text,
    postalCode: text,
    lat: degree,
    lng: degree,
    active: { type: Boolean, required: true },
    ratingSum: { ...amount, default: 0 },
    ratingCount: { ...amount, default: 0 },
  },
  options,
);

const product = new Schema(
  {
    name: text,
    description: text,
    category: { ...text, enum: CATEGORIES },
    unit: text,
    // Which food of src/rules/foods.js this is, and how many g or ml one pack holds. Both or none.
    food: { type: String, default: null },
    packAmount: { type: Number, default: null },
    // What the farmer gets, and what the shop asks. src/rules/prices.js makes the second from the first.
    farmCents: amount,
    priceCents: amount,
    bulk: {
      type: new Schema({ from: amount, farmCents: amount, priceCents: amount }, plain),
      default: null,
    },
    // The sum of its shelves, so a list needs no second search. src/services/shelves.js changes both together.
    stock: amount,
    lowStockAt: amount,
    image: text,
    status: { ...text, enum: PRODUCT_STATES },
    // Why staff said no, or why the farmer declined an offer.
    rejectionReason: textOrEmpty,
    // Only for a product that Freshbee proposed. It stays after the yes, as a record.
    offer: {
      type: new Schema({ by: { type: person, required: true }, at: when, version: amount }, plain),
      default: null,
    },
    // The own photo that shows instead of `image`, and the one that waits for staff.
    photoId: { type: Id, default: null },
    newPhotoId: { type: Id, default: null },
    farmId: { type: Id, required: true, index: true },
    sold: { type: Number, required: true, validate: wholeNumber },
    ratingSum: amount,
    ratingCount: amount,
    createdAt: { type: Date, required: true },
  },
  options,
);
product.index({ status: 1, category: 1, name: 1 });

// One product in one warehouse. Whoever takes something takes it from here.
const shelf = new Schema(
  {
    productId: { type: Id, required: true },
    warehouseId: { type: Id, required: true },
    farmId: { type: Id, required: true, index: true },
    // No upper limit here: a cancelled order must always be able to give its stock back.
    quantity: amount,
    // Copied from the product, so one search finds everything that runs low.
    lowStockAt: amount,
    // When the store asked the farm for more. Empty again as soon as goods arrive.
    askedAt: { type: Date, default: null },
  },
  options,
);
shelf.index({ productId: 1, warehouseId: 1 }, { unique: true });
shelf.index({ warehouseId: 1, quantity: 1 });

const stockChange = new Schema(
  {
    productId: { type: Id, required: true, index: true },
    warehouseId: { type: Id, required: true },
    change: { type: Number, required: true, validate: wholeNumber },
    reason: text,
    stockAfter: amount,
    by: { type: Id, required: true },
    at: { type: Date, required: true },
  },
  options,
);

const transfer = new Schema(
  {
    number: { ...text, unique: true },
    from: {
      type: new Schema({ kind: { ...text, enum: ['farm', 'warehouse'] } }, plain).add(place),
      required: true,
    },
    to: { type: place, required: true },
    km: amount,
    // The day on which it should arrive.
    day: text,
    items: [
      new Schema(
        {
          productId: { type: Id, required: true },
          name: text,
          unit: text,
          quantity: { ...amount, min: 1 },
          received: { type: Number, default: null },
        },
        plain,
      ),
    ],
    status: { ...text, enum: TRANSFER_STATES },
    // Set when a customer waits for these goods. Then they never lie on a shelf where others could buy them.
    order: { type: new Schema({ id: { type: Id, required: true }, number: text }, plain), default: null },
    createdAt: { type: Date, required: true },
  },
  options,
);
transfer.index({ 'to.id': 1, status: 1 });
transfer.index({ 'from.id': 1, status: 1 });
transfer.index({ 'from.id': 1, day: 1 });
transfer.index({ day: 1 });

const review = new Schema(
  {
    productId: { type: Id, required: true },
    customerId: { type: Id, required: true },
    author: text,
    stars: { ...amount, min: 1, max: 5 },
    text: textOrEmpty,
    at: { type: Date, required: true },
  },
  options,
);
review.index({ productId: 1, customerId: 1 }, { unique: true });

export const warehouses = mongoose.model('Warehouse', warehouse);
export const products = mongoose.model('Product', product);
export const shelves = mongoose.model('Shelf', shelf);
export const stockChanges = mongoose.model('StockChange', stockChange);
export const transfers = mongoose.model('Transfer', transfer);
export const reviews = mongoose.model('Review', review);
