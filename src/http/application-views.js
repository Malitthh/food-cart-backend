import { ratingSummaryView } from './rating-views.js';

// An application holds the papers of a person. Only its owner and the admin ever get one of these.

const documentView = ({ id, kind, expires, addedAt }) => ({
  id,
  kind,
  expires: expires ?? null,
  addedAt: addedAt.toISOString(),
});

const DETAILS = Object.freeze([
  ...['name', 'abn', 'phone', 'line1', 'town', 'postalCode', 'lat', 'lng', 'story', 'sells'],
  ...['coldRoom', 'ride', 'plate', 'make', 'model'],
]);
/** Every form has other fields. A screen gets all of them, and null for what this one does not ask. */
const detailsView = (details) =>
  details && Object.fromEntries(DETAILS.map((field) => [field, details[field] ?? null]));

/** For the owner: who of us decided is between us. */
export const applicationView = (application) => ({
  role: application.role,
  status: application.status,
  details: detailsView(application.details),
  wanted: application.wanted.map(({ kind, needed, expires }) => ({ kind, needed, expires })),
  problems: application.problems,
  documents: application.documents.map(documentView),
  message: application.message,
  sentAt: application.sentAt && application.sentAt.toISOString(),
});

export const applicationInsideView = (application) => ({
  ...applicationView(application),
  id: String(application._id),
  version: application.version,
  person: {
    name: application.user.name,
    email: application.user.email,
    active: application.user.active,
    approved: application.user.approved,
  },
  decidedAt: application.decidedAt && application.decidedAt.toISOString(),
  decidedBy: application.decidedBy && { name: application.decidedBy.name },
});

export const noticesView = ({ rows, unread }) => ({
  unread,
  items: rows.map(({ _id, kind, about, number, at, readAt }) => ({
    id: String(_id),
    kind,
    about: String(about),
    number,
    at: at.toISOString(),
    read: readAt !== null,
  })),
});

const round = (km) => Math.round(km * 10) / 10;

/** Before somebody says yes: how far, how much and when. Whose door it is stays closed until then. */
export const jobView = (order) => ({
  id: String(order._id),
  store: { name: order.warehouse.name, town: order.warehouse.town },
  suburb: order.address.city,
  toStoreKm: round(order.toStoreKm),
  toDoorKm: round(order.toDoorKm),
  packs: order.items.reduce((sum, { quantity }) => sum + quantity, 0),
  day: order.delivery.day,
  window: order.delivery.window,
  payCents: order.driverCents,
});

export const overviewView = ({ tasks, people, today, ratings, troubles }) => ({
  tasks,
  people,
  today,
  ratings: {
    stores: ratingSummaryView(ratings.stores),
    drivers: ratingSummaryView(ratings.drivers),
    low: ratings.low,
  },
  troubles: troubles.map(({ order, trouble }) => ({
    id: String(order._id),
    number: order.number,
    store: order.warehouse.name,
    trouble,
    day: order.delivery.day,
    window: order.delivery.window,
    createdAt: order.createdAt.toISOString(),
  })),
});
