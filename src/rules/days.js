const DAY_MS = 24 * 60 * 60 * 1000;

// The shop is in Brisbane. Queensland has no summer time, so a fixed offset is always right.
export const SHOP_OFFSET = '+10:00';
const OFFSET_MS = 10 * 60 * 60 * 1000;

export const MAX_REPORT_DAYS = 366;
export const DEFAULT_REPORT_DAYS = 30;
/** Six weeks: the most that a page with one month has to show. */
export const MAX_CALENDAR_DAYS = 42;

/** How far ahead a farmer may announce goods. Nobody knows a harvest better than that. */
export const MAX_DAYS_AHEAD = 60;

/** The calendar day in the shop, as YYYY-MM-DD. @param {Date} moment */
export function dayOf(moment) {
  return new Date(moment.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The moment a shop day begins. @param {string} day */
export function startOf(day) {
  return new Date(`${day}T00:00:00.000${SHOP_OFFSET}`);
}

/** @param {string} day @param {number} count */
export function addDays(day, count) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

/** @param {string} day @returns {{ first: string, last: string }} */
export function monthOf(day) {
  const first = `${day.slice(0, 7)}-01`;
  // 31 days later it is always the next month.
  return { first, last: addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1) };
}

/** Every day from the first to the last, both included. */
export function daysBetween(from, to) {
  const length = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  return Array.from({ length: Math.max(length, 0) }, (_, index) => addDays(from, index));
}
