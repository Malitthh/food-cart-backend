/** Whom a buyer can rate after a delivery. The product has its own reviews. */
export const RATED = Object.freeze(['store', 'driver']);
/** With one or two stars an admin should look at what went wrong. */
export const LOW_STARS = 2;
/** One angry or one happy person is no average. Up to here everybody but the rated one sees "new". */
export const SHOWN_FROM = 3;

/** One digit after the point, as people say it: 4.7. */
export const averageOf = ({ ratingSum = 0, ratingCount = 0 }) =>
  ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null;

/** For everybody. */
export const shownRating = (row) => ({
  average: (row.ratingCount ?? 0) >= SHOWN_FROM ? averageOf(row) : null,
  count: row.ratingCount ?? 0,
});
