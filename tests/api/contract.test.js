import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PUBLIC } from '../../src/access.js';
import { openapi } from '../support/contract.js';
import { createWorld } from '../support/world.js';

const { app, close } = await createWorld();
await close();
const { routes } = app;
const described = Object.entries(openapi.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, operation]) => [`${method} ${path}`, operation]),
);
const nameOf = (route) => `${route.method} ${route.path.replace(/:(\w+)/, '{$1}')}`;
const operationOf = (route) => Object.fromEntries(described)[nameOf(route)];

const LENGTHS = ['minLength', 'maxLength', 'minItems', 'maxItems'];
const LIMITS = ['type', 'enum', 'const', 'required', 'minimum', 'maximum', ...LENGTHS];

/** Only what a caller must know: names, types and limits, in a fixed form. */
function essence(schema) {
  // The order of a list such as `required` or `enum` says nothing, so it may differ.
  const inOrder = (value) => (Array.isArray(value) ? [...value].sort() : value);
  const own = LIMITS.filter((key) => schema[key] !== undefined).map((key) => [key, inOrder(schema[key])]);
  const properties = Object.entries(schema.properties ?? {}).map(([key, value]) => [key, essence(value)]);
  return {
    ...Object.fromEntries(own),
    ...(schema.properties && { properties: Object.fromEntries(properties) }),
    ...(schema.items && { items: essence(schema.items) }),
    ...(schema.anyOf && { anyOf: schema.anyOf.map(essence) }),
  };
}
const inCode = (schema) => essence(z.toJSONSchema(schema, { io: 'input' }));

/** The types of the pictures that go in and come out. */
const picturesOf = ({ requestBody, responses }) => ({
  upload: Object.keys(requestBody?.content ?? {}).filter((type) => type.startsWith('image/')),
  sends: Object.keys(responses[200]?.content ?? {}).find((type) => type.startsWith('image/')),
});

describe('R8 docs/openapi.yaml', () => {
  it('describes exactly the endpoints that exist', () => {
    expect(described.map(([name]) => name).sort()).toEqual(routes.map(nameOf).sort());
  });

  it('names the pictures that go in and come out', () => {
    for (const route of routes) {
      const { upload = [], sends } = route;
      expect({ [nameOf(route)]: picturesOf(operationOf(route)) }).toEqual({
        [nameOf(route)]: { upload, sends },
      });
    }
  });

  it.each(routes.map((route) => [nameOf(route), route]))('%s: permission, body and query', (_name, route) => {
    const operation = operationOf(route);
    expect(operation['x-permission']).toBe(route.access);
    expect(operation.security).toEqual(route.access === PUBLIC ? [] : undefined);
    expect(Object.keys(operation.responses)).toContain(String(route.status ?? 200));

    const body = operation.requestBody?.content['application/json']?.schema;
    expect(body && essence(body)).toEqual(route.body && inCode(route.body));

    const parameters = (operation.parameters ?? []).map(({ $ref, ...parameter }) =>
      $ref ? openapi.components.parameters[$ref.split('/').at(-1)] : parameter,
    );
    const query = parameters.filter((parameter) => parameter.in === 'query');
    const queryInCode = route.query ? inCode(route.query).properties : {};
    expect(query.map(({ name }) => name).sort()).toEqual(Object.keys(queryInCode).sort());
    // Numbers are text in an address and numbers in the description. boundaries.test.js compares their limits.
    for (const { name, schema } of query.filter(({ schema: own }) => own.type !== 'integer')) {
      expect({ [name]: essence(schema) }).toEqual({ [name]: queryInCode[name] });
    }
  });
});
