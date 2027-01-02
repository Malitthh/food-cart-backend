import * as is from './kinds.js';
import { PAGES, PIN, REASON, VERSION, idOf, place } from './limit-groups.js';

const APPLICANTS = ['restaurant', 'farmer', 'store', 'driver'];
const CATEGORIES = [
  ...['fruit', 'vegetables', 'berries', 'fish', 'meat', 'dairy-eggs', 'grains-flour', 'spices', 'honey-nuts'],
];
const DOCUMENT = is.choice(
  ...['food-licence', 'food-safety', 'insurance', 'store-photo', 'photo-id'],
  ...['licence-front', 'licence-back', 'registration', 'vehicle-insurance'],
);
const sells = is.list(1, 9, (index) => CATEGORIES[index % CATEGORIES.length], 'once');
const SELLS = { sells, 'sells[]': is.choice(...CATEGORIES) };
const WHO = { name: is.text(3, 60), abn: is.abn, phone: is.phone };
const WHERE = { town: is.text(2, 60), postalCode: is.postcode, ...PIN };
const STREET = { line1: is.text(3, 100), ...WHERE };
/** With a plate in the form only an engine fits. The other two are in rules/applications.test.js. */
const RIDE = { ...is.choice('foot', 'bicycle', 'bike', 'van', 'lorry'), inside: ['bike', 'van', 'lorry'] };

const who = { name: 'The Copper Pan', abn: '51 824 753 556', phone: '0491 570 006' };
const where = { town: 'New Farm', ...place };

/** What people send who want to work with us. See limits.js for how to read it. */
const RATED = is.choice('store', 'driver');
export const JOINING_LIMITS = {
  'post /orders/{id}/ratings': {
    as: 'customer',
    body: () => ({ about: 'store', stars: 5, text: 'Well packed.' }),
    fields: { about: RATED, stars: is.whole(1, 5), text: is.longText(0, 500) },
  },
  'get /ratings': { as: 'driver', fields: { ...PAGES, '?about': RATED, '?who': is.id, '?low': is.flag } },
  'get /ratings/summary': { as: 'driver', fields: { '?about': RATED } },
  'put /application/restaurant': {
    as: 'restaurant',
    body: () => ({ ...who, ...where, line1: '10 Example Road' }),
    fields: { ...WHO, ...STREET },
  },
  'put /application/farmer': {
    as: 'farmer',
    body: () => ({ ...who, ...where, story: 'Three generations, one valley.', sells: ['fruit'] }),
    fields: { ...WHO, ...WHERE, ...SELLS, story: is.longText(20, 800) },
  },
  'put /application/store': {
    as: 'store',
    body: () => ({ ...who, ...where, line1: '10 Example Road', sells: ['fruit'], coldRoom: true }),
    fields: { ...WHO, ...STREET, ...SELLS, coldRoom: is.yesOrNo },
  },
  'put /application/driver': {
    as: 'driver',
    body: () => ({
      ...{ abn: who.abn, phone: who.phone, ...where },
      ...{ ride: 'van', plate: '582 VAN', make: 'Suzuki', model: 'Every' },
    }),
    fields: {
      ...{ abn: is.abn, phone: is.phone, ...WHERE, ride: RIDE },
      ...{ plate: is.text(4, 12), make: is.text(2, 40), model: is.text(1, 40) },
    },
  },
  'post /application/documents': {
    as: 'driver',
    query: { kind: 'photo-id' },
    fields: { '?kind': DOCUMENT, '?expires': is.day },
  },
  'patch /application/documents/{id}': {
    as: 'driver',
    body: () => ({ expires: '2027-05-01' }),
    fields: { expires: is.day },
  },
  'get /admin/applications': {
    as: 'admin',
    fields: {
      '?q': is.text(0, 100),
      '?status': is.choice('draft', 'sent', 'returned', 'approved'),
      '?role': is.choice(...APPLICANTS),
      '?expiring': is.flag,
      ...PAGES,
    },
  },
  'post /admin/applications/{id}/approve': {
    as: 'admin',
    body: () => ({ version: 1 }),
    fields: { version: VERSION },
  },
  'post /admin/applications/{id}/return': {
    as: 'admin',
    body: () => ({ version: 1, reason: 'Too dark' }),
    fields: { version: VERSION, reason: REASON },
  },
  'post /notices/read': {
    as: 'customer',
    body: () => ({ ids: [idOf(0)] }),
    fields: { ids: is.list(1, 30, idOf, 'once'), 'ids[]': is.id },
  },
  'post /notices/clear': {
    as: 'customer',
    body: () => ({ ids: [idOf(0)], older: true }),
    fields: { ids: is.list(1, 30, idOf, 'once'), 'ids[]': is.id, older: is.yesOrNo },
  },
};
