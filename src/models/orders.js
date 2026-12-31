import mongoose from 'mongoose';
import { WINDOWS } from '../rules/delivery.js';
import { ORDER_STATES, RUN_STATES } from '../rules/order-states.js';
import { VEHICLE_TYPES } from '../rules/space.js';
import {
  Id,
  Schema,
  address,
  amount,
  business,
  degree,
  options,
  person,
  place,
  plain,
  text,
  textOrEmpty,
} from './parts.js';

const vehicle = new Schema(
  {
    warehouseId: { type: Id, required: true, index: true },
    plate: { ...text, unique: true },
    make: text,
    model: text,
    type: { ...text, enum: VEHICLE_TYPES },
    status: { ...text, enum: ['free', 'on-delivery', 'off-road'] },
  },
  options,
);

const order = new Schema(
  {
    number: { ...text, unique: true },
    customer: new Schema({ id: { type: Id, required: true }, name: text, email: text }, plain),
    business: { type: business, default: null },
    reference: textOrEmpty,
    // What the customer wants to cook with it. The name stays, also when we change a recipe later.
    meals: [new Schema({ recipeId: text, name: text, meal: text, people: amount, portion: text }, plain)],
    items: [
      new Schema(
        {
          productId: { type: Id, required: true },
          name: text,
          unit: text,
          image: text,
          category: text,
          farm: { type: person, required: true },
          farmCents: amount,
          priceCents: amount,
          normalCents: amount,
          bulk: { type: Boolean, required: true },
          quantity: { ...amount, min: 1 },
          lineCents: amount,
        },
        plain,
      ),
    ],
    warehouse: {
      type: new Schema({ lat: degree, lng: degree }, plain).add(place),
      required: true,
    },
    km: amount,
    // Only when missing goods had to move first: where they come from, and when they are here.
    from: { type: place, default: null },
    readyDay: { type: String, default: null },
    arrived: { type: Boolean, required: true },
    places: { ...amount, min: 1 },
    goodsCents: amount,
    farmersCents: amount,
    deliveryCents: amount,
    transferCents: amount,
    plusCents: amount,
    totalCents: amount,
    address: { type: address, required: true },
    delivery: {
      type: new Schema({ day: text, window: { ...text, enum: WINDOWS } }, plain),
      required: true,
    },
    status: { ...text, enum: ORDER_STATES },
    runId: { type: Id, default: null },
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
order.index({ 'customer.id': 1, 'delivery.day': 1 });
order.index({ 'warehouse.id': 1, status: 1 });

const stop = new Schema(
  {
    kind: { ...text, enum: ['warehouse', 'home'] },
    name: text,
    phone: textOrEmpty,
    line1: textOrEmpty,
    line2: textOrEmpty,
    city: text,
    postalCode: text,
    lat: degree,
    lng: degree,
    orders: [
      new Schema(
        {
          id: { type: Id, required: true },
          number: text,
          items: [new Schema({ name: text, unit: text, quantity: amount }, plain)],
        },
        plain,
      ),
    ],
    cashCents: { type: Number, default: null },
    doneAt: { type: Date, default: null },
  },
  plain,
);

const run = new Schema(
  {
    number: { ...text, unique: true },
    day: text,
    window: { ...text, enum: WINDOWS },
    warehouse: { type: place, required: true },
    driver: { type: person, required: true },
    vehicle: {
      type: new Schema({ id: { type: Id, required: true }, plate: text, type: text }, plain),
      required: true,
    },
    status: { ...text, enum: RUN_STATES },
    km: amount,
    stops: [stop],
    createdAt: { type: Date, required: true },
  },
  options,
);
// The database itself refuses to plan a person or a vehicle twice, also when two people plan at once.
run.index({ day: 1, window: 1, 'driver.id': 1 }, { unique: true });
run.index({ day: 1, window: 1, 'vehicle.id': 1 }, { unique: true });
run.index({ 'driver.id': 1, day: 1 });

// What a farm earned with one delivered order. It waits here for a payout.
const earning = new Schema(
  {
    farmId: { type: Id, required: true },
    orderId: { type: Id, required: true },
    orderNumber: text,
    cents: amount,
    at: { type: Date, required: true },
    payoutId: { type: Id, default: null },
  },
  options,
);
earning.index({ farmId: 1, orderId: 1 }, { unique: true });

const payout = new Schema(
  {
    farmId: { type: Id, required: true },
    // The bonus is a part of `cents`.
    cents: amount,
    bonusCents: amount,
    orders: amount,
    at: { type: Date, required: true },
    by: { type: person, required: true },
  },
  options,
);

payout.index({ farmId: 1, at: 1 });
payout.index({ at: 1 });

// The id is the warehouse, the day and the window.
const deliverySlot = new Schema({ _id: String, taken: amount }, options);

const counter = new Schema({ _id: String, value: amount }, options);

export const vehicles = mongoose.model('Vehicle', vehicle);
export const orders = mongoose.model('Order', order);
export const runs = mongoose.model('Run', run);
export const earnings = mongoose.model('Earning', earning);
export const payouts = mongoose.model('Payout', payout);
export const deliverySlots = mongoose.model('DeliverySlot', deliverySlot);
export const counters = mongoose.model('Counter', counter);
