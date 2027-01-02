import { z } from 'zod';
import { RATED } from '../rules/ratings.js';
import { id, longText, onlyTrue, paging, whole } from './common.js';

const about = z.enum(RATED);

export const rating = z.strictObject({ about, stars: whole(1, 5), text: longText(0, 500) });
export const ratingsQuery = z.strictObject({
  about: about.optional(),
  who: id.optional(),
  low: onlyTrue,
  ...paging(),
});
export const ratingSummaryQuery = z.strictObject({ about: about.optional() });
