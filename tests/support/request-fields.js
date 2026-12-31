import { openapi } from './contract.js';

const LIMITS = [
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'pattern',
  'enum',
  'const',
];

function follow(schema) {
  if (!schema.$ref) return schema;
  return follow(
    schema.$ref
      .slice(2)
      .split('/')
      .reduce((part, key) => part[key], openapi),
  );
}

/** Goes through one schema and collects its single values and its lists, each with its limits. */
function walk(found, schema, path) {
  const part = follow(schema);
  const choices = part.anyOf ?? part.oneOf;
  if (choices) {
    const real = choices.filter(({ type }) => type !== 'null');
    for (const choice of real) walk({ ...found, nullable: real.length < choices.length }, choice, path);
    return;
  }
  if (part.properties) {
    for (const [name, own] of Object.entries(part.properties)) {
      const needed = part.required?.includes(name) ?? false;
      walk({ ...found, needed, nullable: false }, own, path ? `${path}.${name}` : name);
    }
    return;
  }
  const { endpoint, needed, nullable, fields } = found;
  const limits = Object.fromEntries(Object.entries(part).filter(([key]) => LIMITS.includes(key)));
  fields.push({ endpoint, field: path, type: part.type, format: part.format, limits, needed, nullable });
  if (part.items) walk({ ...found, needed: true, nullable: false }, part.items, `${path}[]`);
}

function fieldsOf(path, method, { parameters = [], requestBody }) {
  const found = { endpoint: `${method} ${path}`, fields: [], needed: false, nullable: false };
  for (const { in: place, name, schema, required = false } of parameters.map(follow)) {
    if (place === 'query') walk({ ...found, needed: required }, schema, `?${name}`);
  }
  const body = requestBody?.content['application/json']?.schema;
  if (body) walk(found, body, '');
  return found.fields;
}

/**
 * Every field that somebody can send, as docs/openapi.yaml describes it.
 * A query field begins with ?, and [] stands for each entry of a list.
 */
export const requestFields = Object.entries(openapi.paths).flatMap(([path, methods]) =>
  Object.entries(methods).flatMap(([method, endpoint]) => fieldsOf(path, method, endpoint)),
);
