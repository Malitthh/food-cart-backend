import { addDays, dayOf, startOf } from './days.js';

const HOUR = 60 * 60 * 1000;
const DAYS_TO_CHOOSE = 5;
const CLOSES_BEFORE = 2 * HOUR;

export const WINDOWS = Object.freeze(['08-11', '11-14', '14-17', '17-20']);
/** What two vans and a bike can bring in three hours. */
export const ORDERS_PER_WINDOW = 8;

/** @typedef {{ day: string, window: string }} DeliveryTime */

/** The moment the first customer of a window may expect us. @param {DeliveryTime} time */
export const startsAt = ({ day, window }) =>
  new Date(startOf(day).getTime() + Number(window.slice(0, 2)) * HOUR);

/** Every time on the list, open or closed. @param {Date} now @returns {DeliveryTime[]} */
export function timesToChoose(now) {
  const days = Array.from({ length: DAYS_TO_CHOOSE }, (_, index) => addDays(dayOf(now), index));
  return days.flatMap((day) => WINDOWS.map((window) => ({ day, window })));
}

/** Two hours before a window starts we begin to pack, so nobody can join any more. */
export const isOpen = (time, now) => now.getTime() < startsAt(time).getTime() - CLOSES_BEFORE;

export const isOnTheList = (time, now) =>
  timesToChoose(now).some(({ day, window }) => day === time.day && window === time.window);

/** One row per window in the store. @param {DeliveryTime} time */
export const slotId = ({ day, window }) => `${day}/${window}`;
