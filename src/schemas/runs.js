import { z } from 'zod';
import { WINDOWS } from '../rules/delivery.js';
import { RUN_STATES } from '../rules/order-states.js';
import { MAX_PLACES, VEHICLE_TYPES } from '../rules/space.js';
import {
  NOTHING_TO_CHANGE,
  areUnique,
  atLeastOneField,
  day,
  id,
  list,
  paging,
  text,
  whole,
} from './common.js';

// What the stores and the drivers send about runs and vehicles.

export const newRun = z.strictObject({
  day,
  window: z.enum(WINDOWS),
  driverId: id,
  vehicleId: id,
  orderIds: list(id, 1, MAX_PLACES).refine(areUnique, 'Choose each order once'),
});
export const runsQuery = z.strictObject({
  day: day.optional(),
  status: z.enum(RUN_STATES).optional(),
  warehouseId: id.optional(),
  ...paging(),
});
/** Stop 0 is the warehouse, and after it comes at most one home for each place. */
export const stopDone = z.strictObject({ stop: whole(0, MAX_PLACES) });
/** What was on the screen when somebody opened the list. */
const noticeIds = list(id, 1, 30).refine(areUnique, 'List each one once');
export const noticesRead = z.strictObject({ ids: noticeIds });
export const noticesClear = z.strictObject({ ids: noticeIds, older: z.boolean().default(false) });

const vehicleFields = {
  warehouseId: id,
  plate: text(4, 12).toUpperCase(),
  make: text(2, 40),
  model: text(1, 40),
  type: z.enum(VEHICLE_TYPES),
};
export const newVehicle = z.strictObject(vehicleFields);
export const vehicleChange = z
  .strictObject({ ...vehicleFields, status: z.enum(['free', 'off-road']) })
  .partial()
  .refine(atLeastOneField, NOTHING_TO_CHANGE);
export const vehiclesQuery = z.strictObject({
  status: z.enum(['free', 'on-delivery', 'off-road']).optional(),
  warehouseId: id.optional(),
  ...paging(48),
});
