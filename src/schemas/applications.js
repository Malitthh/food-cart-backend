import { z } from 'zod';
import { APPLICANTS } from '../access.js';
import { APPLICATION_STATES, DOCUMENT_KINDS, needsCold } from '../rules/applications.js';
import { CATEGORIES } from '../rules/products.js';
import { RIDES, needsPlate } from '../rules/space.js';
import { areUnique, day, list, longText, onlyTrue, paging, reason, search, text, whole } from './common.js';
import { abn, name, phone, pin, postalCode } from './input.js';

// What people send who want to work with us. Every role has a form of its own.

const place = { town: text(2, 60), postalCode, pin };
const street = { line1: text(3, 100), ...place };
const sells = list(z.enum(CATEGORIES), 1, CATEGORIES.length).refine(areUnique, 'List each one once');

export const restaurantDetails = z.strictObject({ name, abn, phone, ...street });
export const farmDetails = z.strictObject({ name, abn, phone, story: longText(20, 800), sells, ...place });
export const storeDetails = z
  .strictObject({ name, abn, phone, sells, coldRoom: z.boolean(), ...street })
  .refine(({ sells: chosen, coldRoom }) => coldRoom || !needsCold(chosen), {
    path: ['coldRoom'],
    message: 'Meat, fish, milk and eggs need a cold room',
  });

const aboutVehicle = { plate: text(4, 12).toUpperCase(), make: text(2, 40), model: text(1, 40) };
const VEHICLE_FIELDS = Object.keys(aboutVehicle);
/** Only an engine comes with a plate. Nobody on foot has to invent one. */
export const driverDetails = z
  .strictObject({ abn, phone, ...place, ride: z.enum(RIDES), ...z.object(aboutVehicle).partial().shape })
  .superRefine((details, context) => {
    const wanted = needsPlate(details.ride);
    const message = wanted ? 'Tell us about your vehicle' : 'Leave this out without a vehicle';
    for (const field of VEHICLE_FIELDS) {
      if ((details[field] !== undefined) !== wanted)
        context.addIssue({ code: 'custom', path: [field], message });
    }
  });

export const newDocument = z.strictObject({ kind: z.enum(DOCUMENT_KINDS), expires: day.optional() });
export const documentChange = z.strictObject({ expires: day });

export const applicationsQuery = z.strictObject({
  q: search,
  status: z.enum(APPLICATION_STATES).optional(),
  role: z.enum(APPLICANTS).optional(),
  expiring: onlyTrue,
  ...paging(),
});
const version = whole(1, 1_000_000);
export const approval = z.strictObject({ version });
export const returned = z.strictObject({ version, reason });
