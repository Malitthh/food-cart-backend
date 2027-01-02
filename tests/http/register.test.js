import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ACCESS, APPLICANTS, PUBLIC, ROLES } from '../../src/access.js';
import { registerRoutes } from '../../src/http/register.js';
import { UNKNOWN_ID } from '../support/data.js';
import { readAccessTable } from '../support/docs.js';
import { answerOf, byName, nameOf, routes, stepsOf } from '../support/routes.js';

/** What the first step of a route says to this person: nothing, or the code of the refusal. */
function answerFor(step, user) {
  let answer = 'never called on';
  step({ user }, {}, (error) => (answer = error?.code ?? 'may come in'));
  return answer;
}

// The README is the promise, the code is under test. So the expected answers come from the README.
const promised = readAccessTable();
const steps = new Map(routes.map((route) => [route, stepsOf(route)]));

describe('R3 every role at every endpoint', () => {
  it.each(routes.map((route) => [nameOf(route), route]))('%s', (_name, route) => {
    const [first] = steps.get(route);
    const answers = Object.fromEntries(
      ROLES.map((role) => [role, answerFor(first, { role, approved: true })]),
    );
    const mayComeIn = (role) => route.access === PUBLIC || promised[route.access].includes(role);
    const expected = ROLES.map((role) => [role, mayComeIn(role) ? 'may come in' : 'FORBIDDEN']);
    expect(answers).toEqual(Object.fromEntries(expected));
    expect(answerFor(first, null)).toBe(route.access === PUBLIC ? 'may come in' : 'NOT_SIGNED_IN');
  });

  it('keeps a product that is not in the shop for admins', () => {
    const [first] = stepsOf(byName['get /staff/products/{id}']);
    const asked = [null, 'customer', 'restaurant', 'farmer', 'driver', 'store', 'admin'];
    const answers = asked.map((role) => answerFor(first, role && { role, approved: true }));
    expect(answers).toEqual(['NOT_SIGNED_IN', ...Array(5).fill('FORBIDDEN'), 'may come in']);
  });

  it('gives a role that nobody knows nothing', () => {
    const [, [first]] = [...steps].find(([{ access }]) => access === 'profile:own');
    for (const role of ['owner', '', undefined, 'constructor']) {
      expect(answerFor(first, { role, approved: true })).toBe('FORBIDDEN');
    }
  });

  it.each(APPLICANTS)('gives a %s only the own application before an admin says yes', (role) => {
    // Written out, so nobody opens one more door by changing the code alone.
    const OPEN = ['profile:own', 'application:own', ...(role === 'restaurant' ? ['account:close'] : [])];
    for (const route of routes.filter(({ access }) => access !== PUBLIC && promised[access].includes(role))) {
      const expected = OPEN.includes(route.access) ? 'may come in' : 'NOT_APPROVED';
      for (const approved of [false, undefined, 'true', 1]) {
        const answer = answerFor(steps.get(route)[0], { role, approved });
        expect([nameOf(route), answer]).toEqual([nameOf(route), expected]);
      }
    }
  });
});

describe('R3 the access table', () => {
  it('is the same in the README and in the code', () => {
    expect(promised).toEqual(ACCESS);
  });

  it('stops the server when a route has no known permission', () => {
    const forgotten = { method: 'get', path: '/new', handle: async () => null };
    expect(() => registerRoutes({}, [forgotten])).toThrow('get /new has no known permission');
  });
});

const run = (route, req) => answerOf({ method: 'get', path: '/x', access: PUBLIC, ...route }, req);
const why = (work) => work.catch(({ code, details }) => [code, ...Object.keys(details.fields ?? {})]);

describe('R4 what reaches the services', () => {
  it.each(['not-an-id', '{"$gt":""}', 'F'.repeat(24)])('is never the id %s', async (id) => {
    const handle = async () => expect.fail('The service was called');
    expect(await why(run({ handle }, { params: { id } }))).toEqual(['NOT_FOUND']);
  });

  it('is only input that fits, without what a schema does not know', async () => {
    const body = z.strictObject({ name: z.string() });
    const handle = async (context) => context.body;
    const send = (sent) => why(run({ body, handle }, { body: sent }));
    expect(await send({ name: { $gt: '' } })).toEqual(['VALIDATION', 'name']);
    expect(await send({ name: 'Emma', role: 'admin' })).toEqual(['VALIDATION', 'role']);
    expect(await send([])).toEqual(['VALIDATION', 'body']);
    expect(await send(undefined)).toEqual(['VALIDATION', 'body']);
    expect(await send({ name: 'Emma' })).toEqual({ status: 200, body: { data: { name: 'Emma' } } });
  });
});

describe('R8 the form of an answer', () => {
  it('is one thing, a page of a list, or nothing', async () => {
    const user = { role: 'admin' };
    const view = (row, reader) => ({ row, reader: reader.role });
    const page = { page: 2, pageSize: 1, total: 3 };
    const one = await run({ view, handle: async () => 'a', status: 201 }, { user });
    const many = await run({ pageOf: view, handle: async () => ({ rows: ['a'], ...page }) }, { user });
    const nothing = await run({ handle: async () => 'secret', status: 204 }, { params: { id: UNKNOWN_ID } });
    expect(one).toEqual({ status: 201, body: { data: { row: 'a', reader: 'admin' } } });
    expect(many.body).toEqual({ data: [{ row: 'a', reader: 'admin' }], ...page });
    expect(nothing).toEqual({ status: 204, body: undefined });
  });
});
