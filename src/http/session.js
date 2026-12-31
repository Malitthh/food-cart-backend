import { createHash, randomBytes } from 'node:crypto';

export const COOKIE = 'foodcart_session';
const EIGHT_HOURS = 8 * 60 * 60 * 1000;

/** The database only knows the hash. Whoever steals a copy of it cannot sign in with what is there. */
const hashOf = (token) => createHash('sha256').update(token).digest('base64url');

/**
 * Keeps the login in a cookie that page scripts cannot read. The cookie holds a random number and nothing else.
 * What it means is in the database, so signing out really ends it, also for somebody who copied the cookie.
 */
export function createSessions({ store, config, clock }) {
  const cookie = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
  const tokenIn = (req) => (typeof req.cookies[COOKIE] === 'string' ? req.cookies[COOKIE] : '');

  return {
    async start(res, user) {
      const token = randomBytes(32).toString('base64url');
      await store.sessions.insert({
        _id: hashOf(token),
        userId: user._id,
        version: user.sessionVersion,
        expiresAt: new Date(clock().getTime() + EIGHT_HOURS),
      });
      res.cookie(COOKIE, token, { ...cookie, maxAge: EIGHT_HOURS });
    },

    async end(req, res) {
      await store.sessions.remove({ _id: hashOf(tokenIn(req)) });
      res.clearCookie(COOKIE, cookie);
    },

    /** Whose session this is, or null when it is missing, unknown or too old. */
    async read(req) {
      const token = tokenIn(req);
      const session = token && (await store.sessions.findOne({ _id: hashOf(token) }));
      return session && session.expiresAt > clock() ? session : null;
    },
  };
}
