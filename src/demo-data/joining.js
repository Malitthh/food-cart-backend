import { readFileSync } from 'node:fs';
import { addDays, dayOf } from '../rules/days.js';
import { driverDetails, farmDetails, restaurantDetails, storeDetails } from '../schemas/applications.js';
import { DEMO_PASSWORD, SAMPLE_ABN } from './people.js';

const FORMS = Object.freeze({
  restaurant: restaurantDetails,
  farmer: farmDetails,
  store: storeDetails,
  driver: driverDetails,
});
/** In how many days a paper of the demo runs out. */
const VALID_DAYS = Object.freeze({
  'food-licence': 210,
  'food-safety': 190,
  insurance: 160,
  'photo-id': 1400,
  'licence-front': 900,
  registration: 140,
  'vehicle-insurance': 180,
});

const pictures = new Map();
/** Invented papers with the word SAMPLE across them. */
function pictureOf(kind) {
  if (!pictures.has(kind)) {
    pictures.set(kind, readFileSync(new URL(`./documents/${kind}.webp`, import.meta.url)));
  }
  return pictures.get(kind);
}

/** People join the demo through the same steps as in real life, so nobody is in it who could not be. */
export function createJoining({ accounts, applications, store, now }) {
  const fresh = ({ _id }) => store.users.findOne({ _id });

  /** Signs up, fills in the form and adds every paper that is asked for. */
  async function apply({ as, account, details, valid = {} }, without = []) {
    const user = await accounts.signup({ ...account, as, password: DEMO_PASSWORD });
    const form = FORMS[as].parse({ abn: SAMPLE_ABN, phone: account.phone, ...details });
    const { wanted } = await applications.saveDetails(user, as, form);
    for (const { kind, needed, expires } of wanted) {
      if (!needed || without.includes(kind)) continue;
      const day = expires && { expires: addDays(dayOf(now), valid[kind] ?? VALID_DAYS[kind]) };
      await applications.addDocument(user, { kind, ...day }, pictureOf(kind));
    }
    return user;
  }

  async function send(user) {
    await applications.send(user);
    return (await applications.get(user._id)).version;
  }

  return {
    /** Everybody who works with us today. @returns the account as it is after the yes of the admin */
    async welcome(admin, person) {
      const user = await apply(person);
      await applications.approve(admin, user._id, await send(user));
      return fresh(user);
    },

    /** Somebody who is still on the way in. */
    async begin(admin, { until, reason, ...person }) {
      const user = await apply(person, until === 'draft' ? ['food-licence'] : []);
      if (until === 'draft') return;
      const version = await send(user);
      if (until === 'returned') await applications.giveBack(admin, user._id, { version, reason });
    },
  };
}
