import * as forms from '../../src/schemas/applications.js';
import { PASSWORD, uniqueEmail } from './data.js';
import { jpeg } from './pictures.js';

const ABN = '51 824 753 556';
const VALID = '2027-04-30';
const where = { town: 'New Farm', postalCode: '4005' };
const DETAILS = {
  restaurant: { name: 'The Copper Pan', line1: '52 Example Lane', ...where },
  farmer: {
    ...{ name: 'Hillside Farm', story: 'Three generations, one valley, and no hurry.' },
    ...{ sells: ['vegetables'], ...where },
  },
  store: {
    ...{ name: 'Riverside Fresh', line1: '10 Example Road', ...where },
    ...{ sells: ['fruit', 'vegetables'], coldRoom: false },
  },
  driver: { ride: 'foot', ...where },
};
const SCHEMAS = {
  restaurant: forms.restaurantDetails,
  farmer: forms.farmDetails,
  store: forms.storeDetails,
  driver: forms.driverDetails,
};

/** The papers for the details above, written by hand. */
export const PAPERS = Object.freeze({
  restaurant: [{ kind: 'food-licence', expires: VALID }],
  farmer: [{ kind: 'insurance', expires: VALID }],
  store: [{ kind: 'insurance', expires: VALID }, { kind: 'store-photo' }],
  driver: [{ kind: 'photo-id', expires: VALID }],
});
export const CAR_PAPERS = Object.freeze([
  { kind: 'licence-front', expires: VALID },
  { kind: 'licence-back' },
  { kind: 'registration', expires: VALID },
  { kind: 'vehicle-insurance', expires: VALID },
]);

export const detailsOf = (role, changes) =>
  SCHEMAS[role].parse({ abn: ABN, phone: '0491 570 006', ...DETAILS[role], ...changes });

/** Somebody who has just signed up. */
export const newcomer = ({ services }, role) =>
  services.accounts.signup({ name: `New ${role}`, email: uniqueEmail(role), password: PASSWORD, as: role });

/** Somebody who signed up, filled in the form and added these papers, but has not sent it. */
export async function applicant(shop, role, { details, papers = PAPERS[role] } = {}) {
  const { applications } = shop.services;
  const user = await newcomer(shop, role);
  await applications.saveDetails(user, role, detailsOf(role, details));
  const picture = await jpeg(300, 400);
  for (const paper of papers) await applications.addDocument(user, paper, picture);
  const { documents } = await applications.getOwn(user);
  return { user, document: documents[0]?.id ?? null };
}
