import { addDays } from './days.js';
import { needsPlate } from './space.js';

/** draft: being filled in. sent: waits for an admin. returned: an admin asked for something. */
export const APPLICATION_STATES = Object.freeze(['draft', 'sent', 'returned', 'approved']);

/**
 * The papers, and whether one runs out. In Queensland a food business licence lasts 12 months,
 * and an accreditation for meat, eggs, dairy and seafood ends on 31 December.
 */
export const DOCUMENTS = Object.freeze({
  'food-licence': { expires: true },
  'food-safety': { expires: true },
  insurance: { expires: true },
  'store-photo': { expires: false },
  'photo-id': { expires: true },
  'licence-front': { expires: true },
  'licence-back': { expires: false },
  registration: { expires: true },
  'vehicle-insurance': { expires: true },
});
export const DOCUMENT_KINDS = Object.freeze(Object.keys(DOCUMENTS));

const COLD = Object.freeze(['meat', 'fish', 'dairy-eggs']);
// Queensland lets whole fruit and vegetables be sold without a food licence.
const WITHOUT_LICENCE = Object.freeze(['fruit', 'vegetables', 'berries']);
/** Melons, berries and leafy vegetables may need an accreditation. The farm knows, so we ask and do not insist. */
const MAYBE_SAFETY = Object.freeze(['fruit', 'vegetables', 'berries']);

const some = (chosen = [], from) => chosen.some((one) => from.includes(one));
/** Milk, fish and meat need a cold room, and an accreditation. @param {string[]} [sells] */
export const needsCold = (sells) => some(sells, COLD);

const WANTED = Object.freeze({
  restaurant: () => ({ 'food-licence': true }),
  farmer: ({ sells }) => ({
    insurance: true,
    ...(needsCold(sells) && { 'food-safety': true }),
    ...(!needsCold(sells) && some(sells, MAYBE_SAFETY) && { 'food-safety': false }),
  }),
  store: ({ sells = [] }) => ({
    'store-photo': true,
    insurance: true,
    ...(sells.some((one) => !WITHOUT_LICENCE.includes(one)) && { 'food-licence': true }),
    ...(needsCold(sells) && { 'food-safety': true }),
  }),
  // On foot or by bicycle there is nothing to register. We only have to know who comes to the door.
  driver: ({ ride }) =>
    ride && !needsPlate(ride)
      ? { 'photo-id': true }
      : { 'licence-front': true, 'licence-back': true, registration: true, 'vehicle-insurance': true },
});

/**
 * Which documents this person has to send. What they sell decides it, so nobody sends more than we need.
 * @param {string} role @param {{ sells?: string[] } | null} details
 * @returns {{ kind: string, needed: boolean, expires: boolean }[]}
 */
export const documentsFor = (role, details) =>
  Object.entries(WANTED[role](details ?? {})).map(([kind, needed]) => ({
    kind,
    needed,
    expires: DOCUMENTS[kind].expires,
  }));

function problemOf({ needed, expires }, own, today) {
  if (!own) return needed ? 'Add a picture of this' : null;
  if (!expires) return null;
  if (!own.expires) return 'Enter the day until which it is valid';
  return own.expires < today ? 'This is no longer valid' : null;
}

/** What is wrong with the documents, by kind. Empty means that they can be sent. */
export function problemsWith(wanted, documents, today) {
  const found = wanted.map((one) => {
    const own = documents.find(({ kind }) => kind === one.kind);
    return [one.kind, problemOf(one, own, today)];
  });
  return Object.fromEntries(found.filter(([, problem]) => problem));
}

/** An admin hears this many days before a document runs out. */
export const WARN_DAYS = 30;
export const warnUntil = (today) => addDays(today, WARN_DAYS);
/** Nothing is valid for longer, so a later year is a typing mistake. */
export const LONGEST_VALID_DAYS = 15 * 366;

/** A letter on paper must stay readable, so it may be larger than a photo in the shop. */
export const DOCUMENT_PICTURE = Object.freeze({
  square: false,
  steps: [85, 75, 65, 50, 35, 20].map((quality) => ({ side: 1600, quality })),
});
/** So far may a driver live from a store and still be on its list. */
export const DRIVER_KM = 60;
