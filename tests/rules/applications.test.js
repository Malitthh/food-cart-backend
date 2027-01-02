import { describe, expect, it } from 'vitest';
import { driverDetails, storeDetails } from '../../src/schemas/applications.js';
import { documentsFor, problemsWith } from '../../src/rules/applications.js';
import { canBring } from '../../src/rules/carry.js';
import { troubleOf } from '../../src/rules/waiting.js';

const TODAY = '2026-05-01';
/** As a short text: a question mark means that we ask, and do not insist. */
const asked = (role, details) =>
  documentsFor(role, details).map(({ kind, needed }) => (needed ? kind : `${kind}?`));

describe('R18 the papers that we ask for', () => {
  const CAR = ['licence-front', 'licence-back', 'registration', 'vehicle-insurance'];
  it.each([
    ['restaurant', {}, ['food-licence']],
    ['farmer', { sells: ['vegetables'] }, ['insurance', 'food-safety?']],
    ['farmer', { sells: ['grains-flour', 'spices'] }, ['insurance']],
    ['farmer', { sells: ['fruit', 'meat'] }, ['insurance', 'food-safety']],
    ['farmer', { sells: ['fish'] }, ['insurance', 'food-safety']],
    ['farmer', { sells: ['dairy-eggs'] }, ['insurance', 'food-safety']],
    ['store', { sells: ['fruit', 'vegetables', 'berries'] }, ['store-photo', 'insurance']],
    ['store', { sells: ['fruit', 'spices'] }, ['store-photo', 'insurance', 'food-licence']],
    ['store', { sells: ['meat'] }, ['store-photo', 'insurance', 'food-licence', 'food-safety']],
    ['driver', { ride: 'foot' }, ['photo-id']],
    ['driver', { ride: 'bicycle' }, ['photo-id']],
    ['driver', { ride: 'bike' }, CAR],
    ['driver', { ride: 'van' }, CAR],
    ['driver', { ride: 'lorry' }, CAR],
    // Before the form is filled in, the longer list is the safe one.
    ['driver', null, CAR],
  ])('from a %s with %j are %j', (role, details, expected) => {
    expect(asked(role, details)).toEqual(expected);
  });

  it.each([
    ['yesterday', '2026-04-30', 'This is no longer valid'],
    ['today', TODAY, undefined],
    ['tomorrow', '2026-05-02', undefined],
    ['no day', null, 'Enter the day until which it is valid'],
  ])('count until their last day: %s', (_name, expires, problem) => {
    const wanted = documentsFor('restaurant', {});
    const problems = problemsWith(wanted, [{ kind: 'food-licence', expires }], TODAY);
    expect(problems['food-licence']).toBe(problem);
  });

  it('are missed only when we need them', () => {
    const wanted = documentsFor('farmer', { sells: ['berries'] });
    expect(problemsWith(wanted, [], TODAY)).toEqual({ insurance: 'Add a picture of this' });
  });
});

describe('R18 the forms', () => {
  const place = { abn: '51824753556', phone: '0491 570 006', town: 'New Farm', postalCode: '4005' };
  const wrong = (schema, value) =>
    schema
      .safeParse(value)
      .error?.issues.map(({ path }) => path.join('.'))
      .sort() ?? [];
  const car = { plate: '582 VAN', make: 'Suzuki', model: 'Every' };

  it.each(['foot', 'bicycle'])('ask nobody %s for a plate', (ride) => {
    expect(wrong(driverDetails, { ...place, ride })).toEqual([]);
    expect(wrong(driverDetails, { ...place, ride, ...car })).toEqual(['make', 'model', 'plate']);
  });

  it.each(['bike', 'van', 'lorry'])('want to know the %s', (ride) => {
    expect(wrong(driverDetails, { ...place, ride, ...car })).toEqual([]);
    expect(wrong(driverDetails, { ...place, ride })).toEqual(['make', 'model', 'plate']);
  });

  it.each(['meat', 'fish', 'dairy-eggs'])('take no store that sells %s without a cold room', (cold) => {
    const store = { ...place, name: 'Riverside Fresh', line1: '10 Example Road', sells: ['fruit', cold] };
    expect(wrong(storeDetails, { ...store, coldRoom: false })).toEqual(['coldRoom']);
    expect(wrong(storeDetails, { ...store, coldRoom: true })).toEqual([]);
  });
});

describe('R19 who can bring an order', () => {
  const STORE = { lat: -27.4667, lng: 153.0449 };
  /** One degree to the north is 111.2 km, and a road is 1.3 times as long as the straight line. */
  const north = (km) => ({ lat: STORE.lat + km / 1.3 / 111.195, lng: STORE.lng });
  const orderOf = (km, items) => ({
    address: north(km),
    places: Math.ceil(items / 125),
    items: [{ quantity: items }],
  });
  const can = (ride, { home = 0, door = 0, items = 1 }) =>
    canBring({ ride, base: north(home) }, STORE, orderOf(door, items));

  it.each([
    ['foot', 12, 1.49, 1.51],
    ['bicycle', 20, 4.99, 5.01],
  ])('%s: %i packs, and up to the limit in km', (ride, most, near, far) => {
    expect([can(ride, { items: most }), can(ride, { items: most + 1 })]).toEqual([true, false]);
    expect([can(ride, { door: near }), can(ride, { door: far })]).toEqual([true, false]);
    expect([can(ride, { home: near }), can(ride, { home: far })]).toEqual([true, false]);
  });

  it.each([
    ['bike', 375],
    ['van', 1000],
    ['lorry', 2000],
  ])('%s: %i packs, and every door that we deliver to', (ride, most) => {
    expect([can(ride, { items: most }), can(ride, { items: most + 1 })]).toEqual([true, false]);
    expect(can(ride, { door: 80 })).toBe(true);
    expect([can(ride, { home: 59.9 }), can(ride, { home: 60.1 })]).toEqual([true, false]);
  });
});

describe('R19 an order that waits too long', () => {
  const now = new Date('2026-05-01T10:00:00+10:00');
  const ago = (minutes) => new Date(now.getTime() - minutes * 60_000);
  const open = { status: 'processing', runId: null, createdAt: ago(5) };

  it.each([
    ['answered in time', { status: 'pending', createdAt: ago(30) }, null],
    ['nobody answers', { status: 'pending', createdAt: ago(30.1) }, 'not-accepted'],
    ['a driver has it', { ...open, runId: 'x', delivery: { day: TODAY, window: '11-14' } }, null],
    ['one hour to go', { ...open, delivery: { day: TODAY, window: '11-14' } }, 'no-driver'],
    ['four hours to go', { ...open, delivery: { day: TODAY, window: '14-17' } }, null],
    ['on the road', { ...open, status: 'shipped', delivery: { day: TODAY, window: '08-11' } }, null],
  ])('%s', (_name, order, trouble) => {
    expect(troubleOf(order, now)).toBe(trouble);
  });
});
