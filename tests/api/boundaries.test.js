import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '../support/limits.js';
import { requestFields } from '../support/request-fields.js';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { createWorld } from '../support/world.js';

// One world for all, because nothing here depends on what another try left behind.
let world;
const people = new Map();
const ids = {};
beforeAll(async () => {
  world = await createWorld();
  for (const role of ['customer', 'employee', 'driver', 'admin']) people.set(role, await world.as(role));
  people.set('farmer', await world.farmer());
  people.set('restaurant', await world.restaurant());
  const { data } = await people.get('farmer').post('/farm/products', productInput());
  const van = await world.addVehicle();
  ids['/products/{id}'] = data.id;
  ids['/farm/products/{id}'] = data.id;
  ids['/staff/products/{id}'] = data.id;
  ids['/staff/vehicles/{id}'] = van.id;
  ids['/admin/warehouses/{id}'] = world.home.id;
  ids['/admin/users/{id}'] = (await world.as('customer')).user.id;
});
afterAll(() => world.close());

/** Puts a value at a place such as items[].quantity. Undefined leaves the field out. */
function withValue(body, field, value) {
  const changed = structuredClone(body);
  const steps = field.replaceAll('[]', '.0').split('.');
  const last = steps.pop();
  const parent = steps.reduce((part, step) => part[step], changed);
  parent[last] = value;
  return changed;
}

/** One try over real HTTP. */
async function send(endpoint, field, value) {
  const { as, fresh, body, query } = LIMITS[endpoint];
  const [method, template] = endpoint.split(' ');
  const person = fresh ? await world.as(as) : (people.get(as) ?? world.guest());
  const path = template.replace('{id}', ids[template] ?? UNKNOWN_ID).replace('{name}', 'banana-pancakes');
  if (!field.startsWith('?')) {
    const headers = { 'Idempotency-Key': crypto.randomUUID() };
    return person.send(method, path, { body: withValue(body(), field, value), headers });
  }
  const words = Object.entries({ ...query, [field.slice(1)]: value }).filter(([, own]) => own !== undefined);
  return person.send(method, `${path}?${new URLSearchParams(words)}`);
}

/** Long values make a failed test unreadable. */
const short = (value) => String(JSON.stringify(value) ?? 'missing').slice(0, 60);

const nameInAnswer = (field) => field.replace('?', '').replaceAll('[]', '.0');
/** What the answer says about this field, and only a 400 says something. */
async function complaint(endpoint, field, value) {
  const { status, error } = await send(endpoint, field, value);
  if (status === 429 || status >= 500) {
    const why = world.log.errors.map(({ stack }) => stack).join('\n');
    throw new Error(`${endpoint} ${field} = ${short(value)} answered ${status}\n${why}`);
  }
  const fields = status === 400 ? error.fields : {};
  return { all: Object.keys(fields), message: fields[nameInAnswer(field)] };
}

const failures = async (values, isRight, ...place) => {
  const wrong = [];
  for (const value of values) {
    const answer = await complaint(...place, value);
    if (!isRight(answer, value)) wrong.push({ value: short(value), ...answer });
  }
  return wrong;
};

const rows = Object.entries(LIMITS).flatMap(([endpoint, { fields }]) =>
  Object.entries(fields).map(([field, kind]) => [`${endpoint} ${field}`, endpoint, field, kind]),
);
const inContract = new Map(requestFields.map((row) => [`${row.endpoint} ${row.field}`, row]));

describe('R17 the edges of every field', () => {
  it.each(rows)('%s', async (_name, endpoint, field, { outside, inside, message }) => {
    const only = nameInAnswer(field);
    const isRefused = (answer) => answer.all.join() === only && answer.message === message;
    expect(await failures(outside, isRefused, endpoint, field)).toEqual([]);
    // Another rule may still say no, such as a suburb that does not exist. The limit itself may not.
    expect(await failures(inside, (answer) => answer.message !== message, endpoint, field)).toEqual([]);
  });
});

describe('R17 one value of every other class', () => {
  // An address holds only text, so the wrong types do not exist there.
  const canBeSent = (field) => (value) => !field.startsWith('?') || typeof value === 'string';
  // A person who reads one of these knows what to do.
  const isHelpful = (message) =>
    /^(Use|Enter|Choose|Write|Remove|Add|List|Put|This|An id)\b/.test(message) && !/invalid/i.test(message);

  it.each(rows)('%s', async (name, endpoint, field, { bad, good, message }) => {
    const { needed, nullable } = inContract.get(name);
    const refused = [
      ...bad.filter(canBeSent(field)),
      ...(needed && !field.endsWith('[]') ? [undefined] : []),
    ];
    const accepted = [...good.filter(canBeSent(field)), ...(needed ? [] : [undefined])];
    if (!field.startsWith('?')) (nullable ? accepted : refused).push(null);

    const only = nameInAnswer(field);
    const isRefused = (answer) => answer.all.join() === only && isHelpful(answer.message);
    expect(await failures(refused, isRefused, endpoint, field)).toEqual([]);
    const isFine = (answer) => answer.message !== message && !/^This is required/.test(answer.message);
    expect(await failures(accepted, isFine, endpoint, field)).toEqual([]);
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
