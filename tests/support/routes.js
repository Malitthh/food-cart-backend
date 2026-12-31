import { registerRoutes } from '../../src/http/register.js';
import { createRoutes } from '../../src/routes/index.js';

/**
 * Every endpoint as a plain list: its permission, its input and its view. The parts behind it are empty,
 * because these tests look only at what stands in the list.
 */
export const routes = createRoutes({ store: {}, services: {}, sessions: {}, limits: {} });

/** As docs/openapi.yaml writes it, such as "get /orders/{id}". */
export const nameOf = ({ method, path }) => `${method} ${path.replace(/:(\w+)/, '{$1}')}`;

export const byName = Object.fromEntries(routes.map((route) => [nameOf(route), route]));

/** The functions that a request to this endpoint would go through, without the router of Express. */
export function stepsOf(route) {
  let steps;
  const note = (_path, ...own) => (steps = own);
  registerRoutes({ get: note, post: note, put: note, patch: note, delete: note }, [route]);
  return steps;
}

/** Calls the last step, the one that does the work, and collects what it would send. There is no server. */
export async function answerOf(route, req) {
  const res = {
    statusCode: null,
    status: (statusCode) => Object.assign(res, { statusCode }),
    json: (body) => Object.assign(res, { body }),
    send: (body) => Object.assign(res, { body }),
    type: () => res,
    set: () => res,
    end: () => res,
  };
  await stepsOf(route).at(-1)({ params: {}, query: {}, ...req }, res);
  return { status: res.statusCode, body: res.body };
}
