import { z } from 'zod';

const REQUIRED = 'This is required';
const TYPES = Object.freeze({
  boolean: 'This must be true or false',
  string: 'This must be text',
  array: 'This must be a list',
});

/** For the mistakes of a program more than of a person. A message given on a field wins over these. */
function plainMessage(issue) {
  if (issue.code === 'invalid_type') {
    return issue.input === undefined ? REQUIRED : (TYPES[issue.expected] ?? 'This has the wrong form');
  }
  return issue.code === 'invalid_value' ? `Choose one of: ${issue.values.join(', ')}` : undefined;
}
z.config({ customError: plainMessage });

const shown = (number) => number.toLocaleString('en-AU');
const dollars = (cents) => `$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`;
const orMissing = (message) => ({ error: ({ input }) => (input === undefined ? REQUIRED : message) });

// Every message names both limits, so a person knows what to type and does not have to try.
const ranged = (type, min, max, message) => type(orMissing(message)).min(min, message).max(max, message);
export const whole = (min, max, message = `Enter a whole number from ${shown(min)} to ${shown(max)}`) =>
  ranged(z.int, min, max, message);
export const cents = (min, max) => whole(min, max, `Enter an amount from ${dollars(min)} to ${dollars(max)}`);
export const decimal = (min, max) => ranged(z.number, min, max, `Enter a number from ${min} to ${max}`);

const count = (min, max) => (min === 0 ? `at most ${shown(max)}` : `${shown(min)} to ${shown(max)}`);
export const list = (item, min, max) => {
  const message = `Choose ${count(min, max)}`;
  const upTo = z.array(item).max(max, message);
  return min === 0 ? upTo : upTo.min(min, message);
};

/** Passwords are used as they are typed. All other texts go through `text` or `longText`. */
export const rawText = (min, max, message = `Use ${count(min, max)} characters`) =>
  z.string().min(min, message).max(max, message);

const trimmed = (min, max) => {
  const message = `Use ${count(min, max)} characters`;
  return z.string().trim().min(min, message).max(max, message);
};
// A zero byte stops a search in MongoDB, and a hidden line break puts a second line into a list or a label.
const HIDDEN = /[\p{Cc}\u2028\u2029]/u;
const HIDDEN_IN_LONG = /[^\P{Cc}\n\r\t]/u;
/** One line, such as a name. */
export const text = (min, max) =>
  trimmed(min, max).refine((value) => !HIDDEN.test(value), 'Write this in one line, without hidden signs');
/** May have paragraphs, such as the story of a farm. */
export const longText = (min, max) =>
  trimmed(min, max).refine((value) => !HIDDEN_IN_LONG.test(value), 'Remove the hidden signs from this text');

export const reason = longText(3, 200);
export const day = z.iso.date('Use a real date like 2026-01-31');
export const id = z.string().regex(/^[0-9a-f]{24}$/, 'An id has 24 characters: digits and a to f');
// A query string is always text, so numbers there are read from digits only.
export const numberInQuery = (max) => {
  const message = `Enter a whole number from 1 to ${shown(max)}`;
  return z
    .string()
    .regex(/^\d{1,6}$/, message)
    .transform(Number)
    .pipe(z.number().min(1, message).max(max, message));
};
export const paging = (pageSize = 12) => ({
  page: numberInQuery(100_000).default(1),
  pageSize: numberInQuery(48).default(pageSize),
});
export const search = text(0, 100).optional();
export const onlyTrue = z
  .literal('true')
  .transform(() => true)
  .optional();

export const areUnique = (ids) => new Set(ids).size === ids.length;
export const atLeastOneField = (value) => Object.keys(value).length > 0;
export const NOTHING_TO_CHANGE = { message: 'Send at least one field to change' };
