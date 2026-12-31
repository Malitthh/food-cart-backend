// The kinds of fields. Each knows its edges, what is refused just outside, and one sample of every other class.

const shown = (number) => number.toLocaleString('en-AU');
const dollars = (cents) => `$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`;
const upTo = (min, max) => (min === 0 ? `at most ${shown(max)}` : `${shown(min)} to ${shown(max)}`);
const NOT_TEXT = [5, true, [], {}];
const NOT_NUMBERS = ['5', '1e3', '', true, [], {}];

/** Edges where only the numbers matter: one step outside is refused, the edge itself is fine. */
function range(min, max, step, message) {
  return { message, outside: [min - step, max + step], inside: [min, max] };
}

export const whole = (min, max, message = `Enter a whole number from ${shown(min)} to ${shown(max)}`) => ({
  ...range(min, max, 1, message),
  limits: { minimum: min, maximum: max },
  bad: [min + 0.5, 2 ** 53, -(2 ** 53), ...NOT_NUMBERS],
  good: [],
});
export const money = (min, max) => whole(min, max, `Enter an amount from ${dollars(min)} to ${dollars(max)}`);
export const degrees = (most) => ({
  ...range(-most, most, 0.000_001, `Enter a number from ${-most} to ${most}`),
  limits: { minimum: -most, maximum: most },
  bad: NOT_NUMBERS,
  good: [0],
});

const textLimits = (min, max) => ({ minLength: min, maxLength: max });
const lengths = (min, max) => ({
  outside: [...(min > 0 ? ['a'.repeat(min - 1)] : []), 'a'.repeat(max + 1)],
  inside: ['a'.repeat(min), 'a'.repeat(max)],
  message: `Use ${upTo(min, max)} characters`,
  limits: textLimits(min, max),
});
const fill = (start, length) => start.padEnd(length, 'a').slice(0, length);

/** One line. An emoji such as this apple counts as one letter, although JavaScript sees two in it. */
export const text = (min, max) => ({
  ...lengths(min, max),
  bad: [
    ...(min > 0 ? ['', ' '.repeat(max), `  ${'a'.repeat(min - 1)}  `] : []),
    '🍎'.repeat(max + 1),
    fill('a\nb', Math.max(min, 3)),
    fill('a\u0000b', Math.max(min, 3)),
    ...NOT_TEXT,
  ],
  good: [
    `   ${'a'.repeat(min)}   `,
    fill("O'Brien Zoë", Math.max(min, Math.min(max, 11))),
    '🍎'.repeat(max),
    fill('<b>', Math.max(min, 3)),
  ],
});
/** A text that may have paragraphs. */
export const longText = (min, max) => {
  const { bad, good, ...edges } = text(min, max);
  const [lineBreak, others] = [
    bad.filter((value) => String(value).includes('\n')),
    bad.filter((value) => !String(value).includes('\n')),
  ];
  return { ...edges, bad: others, good: [...good, ...lineBreak] };
};
/** Used exactly as it was typed, so spaces count. */
export const password = (min, max, words = '') => {
  const { message, ...edges } = lengths(min, max);
  return { ...edges, message: message + words, bad: ['', ...NOT_TEXT], good: [' '.repeat(min + 1)] };
};
export const newPassword = password(12, 128, ', such as three or four words');

/** Its form decides, not its length. */
const form = (limits, message, { good, bad }) => ({
  limits,
  message,
  outside: bad,
  inside: good,
  bad: NOT_TEXT,
  good: [],
});
const EMAIL_END = `@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.au`;
export const LONGEST_EMAIL = 'a'.repeat(254 - EMAIL_END.length) + EMAIL_END;
export const email = {
  ...form({ maxLength: 254 }, 'Enter a valid email address', {
    good: ['zoe.o-brien+shop@foodcart.example', '  UPPER@foodcart.example ', LONGEST_EMAIL],
    bad: ['', 'zoe', 'zoe@', '@foodcart.example', 'zoe@foodcart', 'a b@foodcart.example', 'a@b@c.example'],
  }),
  bad: [`a${LONGEST_EMAIL}`, 'zoe@foodcart.example\u0000', ...NOT_TEXT],
};
const PHONES = {
  good: ['123456789', '123456789012345', '+61 491 570 006', '0491-570-006'],
  bad: ['12345678', '1234567890123456', '0491  570 006', '0491 57o 006', '++61491570006', '0491570006-'],
};
const PHONE_HELP = 'Enter a phone number with 9 to 15 digits';
export const phone = form({ pattern: /^\+?\d(?:[ -]?\d){8,14}$/ }, PHONE_HELP, {
  ...PHONES,
  bad: ['', ...PHONES.bad],
});
export const phoneOrEmpty = form({ pattern: /^(?:\+?\d(?:[ -]?\d){8,14})?$/ }, PHONE_HELP, {
  ...PHONES,
  good: ['', ...PHONES.good],
});
export const postcode = form({ pattern: /^\d{4}$/ }, 'Enter the 4 digits of the postcode', {
  good: ['4005', '0800'],
  bad: ['', '400', '40055', '40 5', ' 4005', '4oo5', '٤٠٠٥'],
});
export const abn = form({ maxLength: 20 }, 'This is not an ABN. Check the 11 digits', {
  good: ['51824753556', '51 824 753 556', '5 1 824 75 3 5 5 6  '],
  bad: ['', '51824753557', '5182475355', '518247535566', '5 1 824 75 3 5 5 6   ', '51-824-753-556'],
});
export const id = form({ pattern: /^[0-9a-f]{24}$/ }, 'An id has 24 characters: digits and a to f', {
  good: ['f'.repeat(24), '0'.repeat(24)],
  bad: ['', 'f'.repeat(23), 'f'.repeat(25), 'F'.repeat(24), 'g'.repeat(24)],
});
export const image = form({ pattern: /^[a-z-]{2,30}$/ }, 'Choose a picture from the list', {
  good: ['fi', 'a'.repeat(30)],
  bad: ['', 'a', 'a'.repeat(31), '../secret', 'Banana', 'banana.webp'],
});
export const recipe = form({ pattern: /^[a-z-]{3,40}$/ }, 'This is not a recipe', {
  good: ['abc', 'a'.repeat(40)],
  bad: ['', 'ab', 'a'.repeat(41), 'Pancakes', 'pan cakes'],
});
/** Any real day. Which of them somebody may choose is a rule of its own, see services/limits.test.js. */
export const day = form({ pattern: true }, 'Use a real date like 2026-01-31', {
  good: ['2026-05-01', '2028-02-29', '2026-12-31'],
  bad: [
    '',
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '1/5/2026',
    '2026-5-1',
    '2026-05-01T00:00Z',
  ],
});

const otherCase = (value) => value.toUpperCase();
export const choice = (...values) => ({
  limits: { enum: values },
  message: `Choose one of: ${values.join(', ')}`,
  outside: [
    '',
    'unknown',
    ` ${values[0]}`,
    ...values.map(otherCase).filter((value) => !values.includes(value)),
  ],
  inside: values,
  bad: NOT_TEXT,
  good: [],
});
export const flag = {
  limits: { const: 'true' },
  message: 'Choose one of: true',
  outside: ['', 'false', 'TRUE', '1'],
  inside: ['true'],
  bad: [],
  good: [],
};
export const yesOrNo = {
  limits: {},
  message: 'This must be true or false',
  outside: ['true', 0, 1, ''],
  inside: [true, false],
  bad: [[], {}],
  good: [],
};

/** @param {(index: number) => unknown} entry makes entries that are all different @param {string} once */
export const list = (min, max, entry, once) => {
  const of = (length) => Array.from({ length }, (_, index) => entry(index));
  return {
    limits: { ...(min > 0 && { minItems: min }), maxItems: max },
    message: `Choose ${upTo(min, max)}`,
    outside: [...(min > 0 ? [[]] : []), of(max + 1)],
    inside: [of(min), of(1), of(max)],
    bad: [...(once ? [[entry(0), entry(0)]] : []), 'text', {}, 5],
    good: once ? [] : [[entry(0), entry(0)]],
  };
};

/** A number in an address is a text of digits. */
export const inQuery = (max) => ({
  limits: { minimum: 1, maximum: max },
  message: `Enter a whole number from 1 to ${shown(max)}`,
  outside: ['0', String(max + 1)],
  inside: ['1', String(max)],
  bad: ['', '-1', '2.5', '1e3', ' 5', '0x10', '٣', 'ten', '9'.repeat(30)],
  good: ['01'],
});
