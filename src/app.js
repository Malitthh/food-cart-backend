import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { notFound } from './errors.js';
import { errorHandler } from './http/errors.js';
import { createLimits, onlyFromOurPages } from './http/guards.js';
import { registerRoutes } from './http/register.js';
import { createSessions } from './http/session.js';
import { createRoutes } from './routes/index.js';
import { createServices } from './services/index.js';

const LARGEST_BODY = '20kb';

/**
 * Builds the API from its parts. Nothing here reads the environment or opens a connection,
 * so a test can hand in its own store, clock and log.
 *
 * @param {{ store: import('./store/types.js').Store, config: ReturnType<typeof import('./config.js').loadConfig>,
 *   clock?: () => Date, log?: Pick<Console, 'error'>, passwords?: object }} parts
 */
export function createApp({ store, config, clock = () => new Date(), log = console, passwords }) {
  const limits = createLimits(config);
  const sessions = createSessions({ store, config, clock });
  const services = createServices({ store, clock, passwords, documentKey: config.documentKey });
  const routes = createRoutes({ store, services, sessions, limits });

  const api = express.Router();
  api.use(limits.everything);
  api.use(onlyFromOurPages(config.webOrigins));
  api.use(express.json({ limit: LARGEST_BODY }));
  api.use(cookieParser());
  api.use(async (req, res, next) => {
    const session = await sessions.read(req);
    req.user = session && (await services.accounts.findBySession(session));
    // Answers hold personal data, so no browser or proxy may keep a copy.
    res.set('Cache-Control', 'no-store');
    next();
  });
  registerRoutes(api, routes);

  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet());
  app.use('/api/v1', api);
  app.use((_req, _res, next) => next(notFound('This address')));
  app.use(errorHandler(log));
  return Object.assign(app, { routes });
}
