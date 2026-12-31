import { describe, expect, it } from 'vitest';
import { validationError } from '../../src/http/errors.js';
import { LIMITS } from '../support/limits.js';
import { requestFields } from '../support/request-fields.js';
import { byName } from '../support/routes.js';

/** Puts a value at a place such as items[].quantity. Undefined leaves the field out. */
function withValue(body, field, value) {
  const changed = structuredClone(body);
  const steps = field.replaceAll('[]', '.0').split('.');
  const last = steps.pop();
  const parent = steps.reduce((part, step) => part[step], changed);
  if (value === undefined) delete parent[last];
  else parent[last] = value;
  return changed;
}

/** What the schema of this endpoint says about one input. @returns {Record<string, string>} */
function complaints(endpoint, field, value) {
  const { body, query } = LIMITS[endpoint];
  const inQuery = field.startsWith('?');
  const schema = inQuery ? byName[endpoint].query : byName[endpoint].body;
  const { error } = schema.safeParse(
    withValue(inQuery ? { ...query } : body(), field.replace('?', ''), value),
  );
  return error ? validationError(error.issues).details.fields : {};
}

/** Long values make a failed test unreadable. */
const short = (value) => String(JSON.stringify(value) ?? 'missing').slice(0, 60);
const nameInAnswer = (field) => field.replace('?', '').replaceAll('[]', '.0');

/** The values that did not get the answer that they should. */
const failures = (values, isRight, endpoint, field) =>
  values
    .map((value) => {
      const fields = complaints(endpoint, field, value);
      return { value: short(value), all: Object.keys(fields), message: fields[nameInAnswer(field)] };
    })
    .filter((answer) => !isRight(answer));

const rows = Object.entries(LIMITS).flatMap(([endpoint, { fields }]) =>
  Object.entries(fields).map(([field, kind]) => [`${endpoint} ${field}`, endpoint, field, kind]),
);
const inContract = new Map(requestFields.map((row) => [`${row.endpoint} ${row.field}`, row]));

describe('R17 the edges of every field', () => {
  it.each(rows)('%s', (_name, endpoint, field, { outside, inside, message }) => {
    const only = nameInAnswer(field);
    const isRefused = (answer) => answer.all.join() === only && answer.message === message;
    expect(failures(outside, isRefused, endpoint, field)).toEqual([]);
    expect(failures(inside, ({ all }) => all.length === 0, endpoint, field)).toEqual([]);
  });
});

describe('R17 one value of every other class', () => {
  // An address holds only text, so the wrong types do not exist there.
  const canBeSent = (field) => (value) => !field.startsWith('?') || typeof value === 'string';
  // A person who reads one of these knows what to do.
  const isHelpful = (message) =>
    /^(Use|Enter|Choose|Write|Remove|Add|List|Put|This|An id)\b/.test(message) && !/invalid/i.test(message);

  it.each(rows)('%s', (name, endpoint, field, { bad, good, message }) => {
    const { needed, nullable } = inContract.get(name);
    const refused = [
      ...bad.filter(canBeSent(field)),
      ...(needed && !field.endsWith('[]') ? [undefined] : []),
    ];
    const accepted = [...good.filter(canBeSent(field)), ...(needed ? [] : [undefined])];
    if (!field.startsWith('?')) (nullable ? accepted : refused).push(null);

    const only = nameInAnswer(field);
    const isRefused = (answer) => answer.all.join() === only && isHelpful(answer.message);
    expect(failures(refused, isRefused, endpoint, field)).toEqual([]);
    // A rule about two fields may still say no, such as a food without its amount. This field may not.
    const isFine = (answer) => answer.message !== message && !/^This is required/.test(answer.message);
    expect(failures(accepted, isFine, endpoint, field)).toEqual([]);
  });
});

describe('R17 no field is forgotten', () => {
  // A list of plain values has one row for the list and one for its values, as in the contract.
  const names = rows.map(([name]) => name).sort();

  it('every field of docs/openapi.yaml has a row, and no row is left over', () => {
    expect(names).toEqual([...inContract.keys()].sort());
  });

  it('every field has a limit on both sides', () => {
    const ENDS = {
      string: ({ enum: values, pattern, maxLength, const: only }) => values ?? pattern ?? maxLength ?? only,
      integer: ({ minimum, maximum }) => minimum !== undefined && maximum !== undefined,
      number: ({ minimum, maximum }) => minimum !== undefined && maximum !== undefined,
      array: ({ maxItems }) => maxItems !== undefined,
      boolean: () => true,
    };
    const endless = requestFields.filter(({ type, limits }) => !ENDS[type](limits));
    expect(endless.map(({ endpoint, field }) => `${endpoint} ${field}`)).toEqual([]);
  });

  it.each(rows)('%s has the same limits here and there', (name, _endpoint, _field, { limits }) => {
    const { pattern, enum: values, ...numbers } = inContract.get(name).limits;
    const { pattern: ownPattern, enum: ownValues, ...ownNumbers } = limits;
    expect({ minLength: 0, ...numbers }).toEqual({ minLength: 0, ...ownNumbers });
    expect(values?.toSorted()).toEqual(ownValues?.toSorted());
    if (ownPattern instanceof RegExp) expect(pattern).toBe(ownPattern.source);
    else expect(Boolean(pattern)).toBe(Boolean(ownPattern));
  });
});
