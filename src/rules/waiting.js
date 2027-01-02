import { startsAt } from './delivery.js';

const MINUTE = 60 * 1000;
/** A store has this long to answer an order. Then an admin hears of it. */
export const ANSWER_MINUTES = 30;
/** So long before the customer expects the food, somebody must have the job. */
export const DRIVER_MINUTES = 90;

export const answerBefore = (now) => new Date(now.getTime() - ANSWER_MINUTES * MINUTE);

/** What is wrong with an open order, or null. An order must never wait without anybody knowing. */
export function troubleOf({ status, createdAt, delivery, runId }, now) {
  if (status === 'pending') return createdAt < answerBefore(now) ? 'not-accepted' : null;
  if (status !== 'processing' || runId) return null;
  return startsAt(delivery).getTime() - now.getTime() < DRIVER_MINUTES * MINUTE ? 'no-driver' : null;
}
