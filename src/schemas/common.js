import { z } from 'zod';

const LIMIT_TEXT = {
  string: (limit, word) => `Use at ${word} ${limit} characters`,
  array: (limit, word) => `Add at ${word} ${limit}`,
};

/** Plain messages for the mistakes a person makes. A message given on a field wins over these. */
function plainMessage(issue) {
  if (issue.code === 'invalid_type')
    return issue.input === undefined
      ? 'This is required'
      : `Must be ${issue.expected === 'int' ? 'a whole number' : `of the type ${issue.expected}`}`;
  if (issue.code === 'invalid_value') return `Must be one of: ${issue.values.join(', ')}`;
  if (issue.code !== 'too_small' && issue.code !== 'too_big') return undefined;
  const [limit, word, side] =
    issue.code === 'too_small' ? [issue.minimum, 'least', 'or more'] : [issue.maximum, 'most', 'or less'];
  return LIMIT_TEXT[issue.origin]?.(limit, word) ?? `Must be ${limit} ${side}`;
}
z.config({ customError: plainMessage });

export const text = (min, max) => z.string().trim().min(min).max(max);
export const reason = text(3, 200);
export const day = z.iso.date('Use a date like 2026-01-31');
export const id = z.string().regex(/^[0-9a-f]{24}$/, 'This is not an id');
// A query string is always text, so numbers there are read from digits only.
export const numberInQuery = (max) =>
  z
    .string()
    .regex(/^\d{1,6}$/, 'Must be a whole number')
    .transform(Number)
    .pipe(z.number().min(1).max(max));
export const paging = (pageSize = 12) => ({
  page: numberInQuery(100_000).default(1),
  pageSize: numberInQuery(48).default(pageSize),
});
export const search = z.string().trim().max(100).optional();
export const onlyTrue = z
  .literal('true')
  .transform(() => true)
  .optional();
