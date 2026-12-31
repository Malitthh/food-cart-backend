import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS, PUBLIC, ROLES } from '../../src/access.js';
import { registerRoutes } from '../../src/http/register.js';
import { UNKNOWN_ID } from '../support/data.js';
import { readAccessTable } from '../support/docs.js';
import { createWorld } from '../support/world.js';

// The README is the promise, the code is under test. So the expected answers come from the README.
const promised = readAccessTable();
let world;
const people = {};

beforeAll(async () => {
  world = await createWorld();
  people.guest = world.guest();
  for (const role of ROLES) people[role] = await world.as(role);
});
afterAll(() => world.close());

// Routes are needed before the first test runs, to give each its own line in the report.
const { app, close } = await createWorld();
const routes = app.routes.filter((route) => route.access !== PUBLIC);
await close();

describe('R3 every role at every protected endpoint', () => {
  describe.each(routes.map((route) => [`${route.method} ${route.path}`, route]))('%s', (_name, route) => {
    it.each(['guest', ...ROLES])('%s', async (who) => {
      const { method, path, access } = route;
      // An empty body and an unknown id: a person who may come in gets 400 or 404, and nothing changes.
      const body = method === 'get' || method === 'delete' ? undefined : {};
      const { status, error } = await people[who].send(method, path.replace(/:\w+/, UNKNOWN_ID), { body });

      if (who === 'guest') expect([status, error.code]).toEqual([401, 'NOT_SIGNED_IN']);
      else if (promised[access].includes(who)) expect([200, 204, 400, 404]).toContain(status);
      else expect([status, error.code]).toEqual([403, 'FORBIDDEN']);
    });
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
