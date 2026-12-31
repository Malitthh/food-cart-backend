import mongoose from 'mongoose';
import { ROLES } from '../access.js';
import { WINDOWS } from '../rules/delivery.js';
import { ORDER_STATES } from '../rules/order-states.js';
import { CATEGORIES, PRODUCT_STATES } from '../rules/products.js';

const { Schema } = mongoose;
const Id = Schema.Types.ObjectId;

const wholeNumber = { validator: Number.isSafeInteger, message: '{PATH} must be a whole number' };
const text = { type: String, required: true };
// Mongoose treats "" as missing when a text is required, and these may be empty.
const textOrEmpty = { type: String, default: '' };
const amount = { type: Number, required: true, min: 0, validate: wholeNumber };
const plain = { _id: false };
const options = { versionKey: false, strict: 'throw' };

const address = new Schema(
  { name: text, phone: text, line1: text, line2: textOrEmpty, city: text, postalCode: text },
  plain,
);

const user = new Schema(
  {
    name: text,
    email: { ...text, unique: true },
    passwordHash: text,
    role: { ...text, enum: ROLES },
    phone: textOrEmpty,
    address: { type: address, default: null },
    active: { type: Boolean, required: true },
    favourites: [Id],
    // Part of every session. Raising it ends all sessions of this account.
    sessionVersion: amount,
    createdAt: { type: Date, required: true },
  },
  options,
);
user.index({ role: 1, active: 1 });

const product = new Schema(
  {
    name: text,
    description: text,
    category: { ...text, enum: CATEGORIES },
    unit: text,
    priceCents: amount,
    costCents: amount,
    // No upper limit here: a cancelled order must always be able to give its stock back.
    stock: amount,
    lowStockAt: amount,
    image: text,
    status: { ...text, enum: PRODUCT_STATES },
    rejectionReason: textOrEmpty,
    supplierId: { type: Id, required: true, index: true },
    sold: { type: Number, required: true, validate: wholeNumber },
    ratingSum: amount,
    ratingCount: amount,
    createdAt: { type: Date, required: true },
  },
  options,
);
product.index({ status: 1, category: 1, name: 1 });

const stockChange = new Schema(
  {
    productId: { type: Id, required: true, index: true },
    change: { type: Number, required: true, validate: wholeNumber },
    reason: text,
    stockAfter: amount,
    by: { type: Id, required: true },
    at: { type: Date, required: true },
  },
  options,
);

const vehicle = new Schema(
  {
    plate: { ...text, unique: true },
    make: text,
    model: text,
    type: { ...text, enum: ['bike', 'van', 'lorry'] },
    status: { ...text, enum: ['free', 'on-delivery', 'off-road'] },
  },
  options,
);

const order = new Schema(
  {
    number: { ...text, unique: true },
    customer: new Schema({ id: { type: Id, required: true }, name: text, email: text }, plain),
    items: [
      new Schema(
        {
          productId: { type: Id, required: true },
          name: text,
          unit: text,
          image: text,
          category: text,
          priceCents: amount,
          costCents: amount,
          quantity: { ...amount, min: 1 },
          lineCents: amount,
        },
        plain,
      ),
    ],
    goodsCents: amount,
    deliveryCents: amount,
    totalCents: amount,
    address: { type: address, required: true },
    delivery: {
      type: new Schema({ day: text, window: { ...text, enum: WINDOWS } }, plain),
      required: true,
    },
    status: { ...text, enum: ORDER_STATES },
    vehicle: { type: new Schema({ id: { type: Id, required: true }, plate: text }, plain), default: null },
    history: [
      new Schema(
        {
          status: { ...text, enum: ORDER_STATES },
          at: { type: Date, required: true },
          by: new Schema({ name: text, role: text }, plain),
        },
        plain,
      ),
    ],
    idempotencyKey: text,
    // Tells a repeated request from a different one that reuses the key.
    requestHash: text,
    createdAt: { type: Date, required: true },
  },
  options,
);
order.index({ 'customer.id': 1, idempotencyKey: 1 }, { unique: true });
order.index({ status: 1, createdAt: -1 });
order.index({ createdAt: -1 });
order.index({ 'delivery.day': 1 });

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

// The id is the day and the window, such as 2026-05-01/08-11.
const deliverySlot = new Schema({ _id: String, taken: amount }, options);

const counter = new Schema({ _id: String, value: amount }, options);

export const models = Object.freeze({
  users: mongoose.model('User', user),
  products: mongoose.model('Product', product),
  stockChanges: mongoose.model('StockChange', stockChange),
  vehicles: mongoose.model('Vehicle', vehicle),
  orders: mongoose.model('Order', order),
  reviews: mongoose.model('Review', review),
  deliverySlots: mongoose.model('DeliverySlot', deliverySlot),
  counters: mongoose.model('Counter', counter),
});
