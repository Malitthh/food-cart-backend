import mongoose from 'mongoose';
import { ROLES } from '../access.js';
import { RIDES } from '../rules/space.js';
import { Id, Schema, address, amount, business, degree, options, plain, text, textOrEmpty } from './parts.js';

// Dishes only by their id: what they need and cost is worked out when somebody looks.
const menu = new Schema(
  { id: text, name: text, recipeIds: [String], people: amount, portion: text },
  { ...plain, id: false },
);

const user = new Schema(
  {
    name: text,
    email: { ...text, unique: true },
    passwordHash: text,
    role: { ...text, enum: ROLES },
    phone: textOrEmpty,
    // Everybody but a home joins with an application. Until an admin says yes, the account can do nothing else.
    approved: { type: Boolean, required: true },
    // The building of a store. It decides which stock, orders and runs this person sees.
    warehouseId: { type: Id, default: null },
    // How a driver brings things. Somebody on foot or on a bicycle has no row in `vehicles`.
    ride: { type: String, enum: RIDES },
    // Where a driver starts from. Only the stores around it can plan a run for them.
    base: {
      type: new Schema({ town: text, postalCode: text, lat: degree, lng: degree }, plain),
      default: null,
    },
    address: { type: address, default: null },
    // Only a restaurant has one. It opens the bulk prices.
    business: { type: business, default: null },
    // Freshbee Plus. After leaving, it still counts until the paid days are over.
    plus: new Schema(
      { active: { type: Boolean, required: true }, until: { type: Date, default: null } },
      plain,
    ),
    active: { type: Boolean, required: true },
    favourites: [Id],
    menus: [menu],
    // Part of every session. Raising it ends all sessions of this account.
    sessionVersion: amount,
    // Of a driver: the stars from the door, and how many people gave some.
    ratingSum: { ...amount, default: 0 },
    ratingCount: { ...amount, default: 0 },
    // Raised by steps that must not happen twice at once for one person. Two of them write it, so they clash.
    turns: { ...amount, default: 0 },
    createdAt: { type: Date, required: true },
  },
  options,
);
user.index({ role: 1, active: 1 });

// One farm for each farmer, so it has the id of the farmer.
const farm = new Schema(
  {
    _id: Id,
    name: text,
    headline: textOrEmpty,
    story: text,
    town: text,
    postalCode: text,
    lat: degree,
    lng: degree,
    // Products of this farm, in the order its page shows them.
    favourites: [Id],
  },
  options,
);

// The id is the hash of what the cookie holds. MongoDB deletes a row by itself when its time is over.
const session = new Schema(
  {
    _id: String,
    userId: { type: Id, required: true },
    version: amount,
    expiresAt: { type: Date, required: true },
  },
  options,
);
session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const users = mongoose.model('User', user);
export const farms = mongoose.model('Farm', farm);
export const sessions = mongoose.model('Session', session);
