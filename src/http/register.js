import { ACCESS, PUBLIC, mayUse, mayUseNow } from '../access.js';
import { AppError, notFound } from '../errors.js';
import { id as idSchema } from '../schemas/input.js';
import { validationError } from './errors.js';
import { readPicture } from './uploads.js';

/**
 * One endpoint, described in one place.
 *
 * @typedef {object} Route
 * @property {'get'|'post'|'put'|'patch'|'delete'} method
 * @property {string} path
 * @property {string} access a permission from access.js, or 'public'
 * @property {import('zod').ZodType} [body]
 * @property {import('zod').ZodType} [query]
 * @property {import('express').RequestHandler[]} [limits]
 * @property {string[]} [upload] the body is a picture of one of these types, not JSON
 * @property {string} [sends] the answer is bytes of this type, not JSON
 * @property {number} [status] default 200
 * @property {(result: any, reader?: any) => object} [view] shapes a single answer for who asks
 * @property {(row: any, reader?: any) => object} [pageOf] shapes each row of a list
 * @property {(context: { user: any, id: string, body: any, query: any, req: any, res: any }) => Promise<any>} handle
 */

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error.issues);
  return result.data;
};

function checkAccess(access) {
  return (req, _res, next) => {
    if (access === PUBLIC) return next();
    if (!req.user) return next(new AppError('NOT_SIGNED_IN', 'Please sign in first.'));
    if (mayUseNow(req.user, access)) return next();
    if (mayUse(req.user.role, access)) {
      return next(new AppError('NOT_APPROVED', 'We have to approve your account first.'));
    }
    return next(new AppError('FORBIDDEN', 'Your account may not do this.'));
  };
}

/** @param {Route} route */
const run = (route) => async (req, res) => {
  const { id } = req.params;
  if (id !== undefined && !idSchema.safeParse(id).success) throw notFound('This');
  const context = {
    user: req.user,
    id,
    body: route.body && parse(route.body, req.body),
    query: route.query && parse(route.query, req.query),
    req,
    res,
  };
  res.status(route.status ?? 200);
  const result = await route.handle(context);
  if (res.statusCode === 204) return res.end();
  if (route.sends) return res.type(route.sends).send(result);
  if (!route.pageOf) return res.json({ data: route.view ? route.view(result, req.user) : result });
  const { rows, page, pageSize, total } = result;
  return res.json({ data: rows.map((row) => route.pageOf(row, req.user)), page, pageSize, total });
};

/** @param {import('express').Router} router @param {Route[]} routes */
export function registerRoutes(router, routes) {
  for (const route of routes) {
    // Stops the server at the start, so a route can never go live without a decision about access.
    if (route.access !== PUBLIC && !ACCESS[route.access]) {
      throw new Error(`${route.method} ${route.path} has no known permission`);
    }
    const upload = route.upload ? [readPicture(route.upload)] : [];
    router[route.method](
      route.path,
      checkAccess(route.access),
      ...(route.limits ?? []),
      ...upload,
      run(route),
    );
  }
}
