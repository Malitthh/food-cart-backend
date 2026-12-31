import { AppError } from '../errors.js';

/** Turns the list of problems from zod into one message per field. */
export function validationError(issues) {
  const fields = {};
  for (const issue of issues) {
    const unknown = issue.code === 'unrecognized_keys' ? issue.keys : null;
    for (const key of unknown ?? [undefined]) {
      const path = [...issue.path, ...(key === undefined ? [] : [key])].join('.') || 'body';
      fields[path] ??= unknown ? 'This field is not allowed here' : issue.message;
    }
  }
  return new AppError('VALIDATION', 'Please check the form.', { fields });
}

/** Errors of Express itself, such as broken JSON, carry a 4xx status. */
function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error.type === 'entity.too.large') return new AppError('VALIDATION', 'The request is too large.');
  if (error.status >= 400 && error.status < 500)
    return new AppError('VALIDATION', 'The request cannot be read.');
  return null;
}

const EMAIL = /[^\s"'<>]+@[^\s"'<>]+/g;

/** The last stop for every error. The details of a surprise go to the log, never to the caller. */
export function errorHandler(log) {
  // Express knows an error handler by its four parameters.
  return (error, req, res, _next) => {
    const known = toAppError(error);
    if (!known)
      log.error({
        message: 'Request failed',
        // A log is read by more people than the database, so no email of a customer goes in.
        method: req.method,
        path: req.path,
        stack: String(error.stack).replace(EMAIL, '[email]'),
      });
    const { status, code, message, details } =
      known ?? new AppError('INTERNAL', 'Something went wrong on our side. Please try again.');
    res.status(status).json({ error: { code, message, ...details } });
  };
}
