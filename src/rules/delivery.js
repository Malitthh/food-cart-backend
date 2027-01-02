import { addDays, dayOf, startOf } from './days.js';
import { supplyDay } from './ways.js';

const HOUR = 60 * 60 * 1000;
const DAYS_TO_CHOOSE = 5;
const PACK_HOURS = 2;
const KM_PER_STEP = 50;
/** So far a driver needs no extra hours. */
const EASY_KM = 50;

export const WINDOWS = Object.freeze(['08-11', '11-14', '14-17', '17-20']);

/** @typedef {{ day: string, window: string }} DeliveryTime */

/** The moment the first customer of a window may expect us. @param {DeliveryTime} time */
export const startsAt = ({ day, window }) =>
  new Date(startOf(day).getTime() + Number(window.slice(0, 2)) * HOUR);

/** The normal way: from the nearest warehouse, which has everything. */
const NEAR = Object.freeze({ km: 0, transferKm: null });

/** Every time on the list, open or closed. Goods that must come first shift the list to the next supply day. */
export function timesToChoose(now, { transferKm } = NEAR) {
  const first = transferKm === null ? dayOf(now) : supplyDay(dayOf(now), transferKm);
  const days = Array.from({ length: DAYS_TO_CHOOSE }, (_, index) => addDays(first, index));
  return days.flatMap((day) => WINDOWS.map((window) => ({ day, window })));
}

/** Hours to pack and to drive there. A home that is far away needs an earlier start. */
export const hoursBefore = (km) => PACK_HOURS * (1 + Math.max(0, Math.ceil((km - EASY_KM) / KM_PER_STEP)));

export const isOpen = (time, now, { km } = NEAR) =>
  now.getTime() < startsAt(time).getTime() - hoursBefore(km) * HOUR;

export const isOnTheList = (time, now, way = NEAR) =>
  timesToChoose(now, way).some(({ day, window }) => day === time.day && window === time.window);

/** One row per warehouse and window in the store. @param {string} warehouseId @param {DeliveryTime} time */
export const slotId = (warehouseId, { day, window }) => `${warehouseId}/${day}/${window}`;
