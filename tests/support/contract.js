import { readFileSync } from 'node:fs';
import addFormats from 'ajv-formats';
import Ajv from 'ajv/dist/2020.js';
import { parse } from 'yaml';

/** The published description of the API. */
export const openapi = parse(readFileSync('docs/openapi.yaml', 'utf8'));

const ajv = new Ajv({ strict: false, allErrors: true, validateSchema: false });
addFormats(ajv);
ajv.addSchema(openapi, 'api');

const pointer = (parts) => parts.map((part) => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
const templates = Object.keys(openapi.paths).map((path) => ({
  path,
  pattern: new RegExp(`^${path.replace(/\{\w+\}/g, '[^/]+')}$`),
}));

/** An exact address such as /orders/quote wins over /orders/{id}. */
function findPath(pathname) {
  return openapi.paths[pathname] ? pathname : templates.find(({ pattern }) => pattern.test(pathname))?.path;
}

function schemaFor(path, method, status) {
  const response = openapi.paths[path][method].responses[status];
  if (!response)
    throw new Error(`${method} ${path} answered ${status}, which docs/openapi.yaml does not describe`);
  const place = response.$ref?.slice(2).split('/') ?? ['paths', path, method, 'responses', String(status)];
  const described = response.$ref ? openapi.components.responses[place.at(-1)] : response;
  if (!described.content) return null;
  return ajv.getSchema(`api#/${pointer([...place, 'content', 'application/json', 'schema'])}`);
}

function checkBytes(path, method, status, type) {
  if (openapi.paths[path][method].responses[status]?.content?.[type]) return;
  throw new Error(`${method} ${path} ${status} should not send ${type}`);
}

/** Throws when an answer is not what the description promises. */
export function checkAnswer({ method, pathname, status, body, type }) {
  const path = findPath(pathname);
  if (!path || !openapi.paths[path][method]) return;
  if (Buffer.isBuffer(body)) return void checkBytes(path, method, status, type);
  const validate = schemaFor(path, method, status);
  if (!validate && body !== null) throw new Error(`${method} ${path} ${status} should have no body`);
  if (validate && !validate(body)) {
    throw new Error(
      `${method} ${path} ${status} differs from docs/openapi.yaml: ${ajv.errorsText(validate.errors)}`,
    );
  }
}
