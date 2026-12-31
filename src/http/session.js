import { SignJWT, jwtVerify } from 'jose';

export const COOKIE = 'foodcart_session';
const EIGHT_HOURS_IN_SECONDS = 8 * 60 * 60;
const ALGORITHM = 'HS256';

/** Keeps the login in a cookie that page scripts cannot read. */
export function createSessions({ config, clock }) {
  const secret = new TextEncoder().encode(config.jwtSecret);
  const cookie = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };

  return {
    async start(res, user) {
      const now = Math.floor(clock().getTime() / 1000);
      const token = await new SignJWT({ version: user.sessionVersion })
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(String(user._id))
        .setIssuedAt(now)
        .setExpirationTime(now + EIGHT_HOURS_IN_SECONDS)
        .sign(secret);
      res.cookie(COOKIE, token, { ...cookie, maxAge: EIGHT_HOURS_IN_SECONDS * 1000 });
    },

    end: (res) => res.clearCookie(COOKIE, cookie),

    /** Who the cookie says it is, or null when it is missing, changed or too old. */
    async read(req) {
      const token = req.cookies[COOKIE];
      if (!token) return null;
      try {
        const { payload } = await jwtVerify(token, secret, { algorithms: [ALGORITHM], currentDate: clock() });
        return { userId: payload.sub, sessionVersion: payload.version };
      } catch {
        return null;
      }
    },
  };
}
