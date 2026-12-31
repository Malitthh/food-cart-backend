import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../errors.js';
import { onlyAFewAtOnce } from './uploads.js';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);
const MINUTE = 60 * 1000;

/** Another website can make a browser send our cookie, but the browser then also names that website. */
export function onlyFromOurPages(webOrigins) {
  return (req, _res, next) => {
    const { origin } = req.headers;
    if (READ_ONLY.has(req.method) || origin === undefined || webOrigins.includes(origin)) return next();
    return next(new AppError('FORBIDDEN', 'This website may not change data here.'));
  };
}

const limiter = (options) =>
  rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // The front end's proxy always adds this header. TRUST_PROXY decides whether we believe it.
    validate: { xForwardedForHeader: false },
    handler: (_req, _res, next) =>
      next(new AppError('TOO_MANY_REQUESTS', 'Too many tries. Please wait a while and try again.')),
    ...options,
  });

const address = (req) => ipKeyGenerator(req.ip ?? '');
const person = (req) => String(req.user._id);
const typedEmail = (req) => String(req.body?.email).trim().toLowerCase();

/** Slows down password guessing without locking out people who sign in correctly. */
export function createLimits({ signupsPerHour, photosPerHour, requestsPerMinute }) {
  const failures = { windowMs: 15 * MINUTE, skipSuccessfulRequests: true };
  const wrongLogin = { ...failures, requestWasSuccessful: (_req, res) => res.statusCode !== 401 };
  return {
    // Far more than a person needs, and too little to copy the shop or to keep the server busy.
    everything: limiter({ windowMs: MINUTE, limit: requestsPerMinute, keyGenerator: address }),
    login: [
      limiter({ ...wrongLogin, limit: 10, keyGenerator: (req) => `${address(req)} ${typedEmail(req)}` }),
      // One password tried on many accounts never reaches the limit above.
      limiter({ ...wrongLogin, limit: 100, keyGenerator: address }),
    ],
    signup: [limiter({ windowMs: 60 * MINUTE, limit: signupsPerHour, keyGenerator: address })],
    password: [limiter({ ...failures, limit: 10, keyGenerator: person })],
    photo: [
      limiter({ windowMs: 60 * MINUTE, limit: photosPerHour, keyGenerator: person }),
      onlyAFewAtOnce({ perPerson: 3, everybody: 20 }),
    ],
  };
}
