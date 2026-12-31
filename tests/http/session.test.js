import { beforeEach, describe, expect, it } from 'vitest';
import { COOKIE, createSessions } from '../../src/http/session.js';
import { UNKNOWN_ID } from '../support/data.js';
import { openStore } from '../support/shop.js';

const EIGHT_HOURS = 8 * 60 * 60 * 1000;
const user = { _id: UNKNOWN_ID, sessionVersion: 3 };
let store;
let now;
beforeEach(async () => {
  store = await openStore();
  now = new Date('2026-05-01T08:00:00Z');
});
const open = (production = false) => createSessions({ store, config: { production }, clock: () => now });

/** Signs in, and answers what the browser would keep. */
async function signIn(sessions) {
  let kept;
  await sessions.start({ cookie: (name, token, options) => (kept = { name, token, options }) }, user);
  return { ...kept, req: { cookies: { [kept.name]: kept.token } } };
}

describe('R4 the session', () => {
  it.each([true, false])(
    'lives in a cookie that scripts cannot read, in production: %s',
    async (production) => {
      const { name, options } = await signIn(open(production));
      expect(name).toBe(COOKIE);
      expect(options).toEqual({
        httpOnly: true,
        sameSite: 'lax',
        secure: production,
        path: '/',
        maxAge: EIGHT_HOURS,
      });
    },
  );

  it('holds a random number, and the database only its hash', async () => {
    const sessions = open();
    const [first, second] = [await signIn(sessions), await signIn(sessions)];
    expect(first.token).toMatch(/^[\w-]{43}$/);
    expect(second.token).not.toBe(first.token);
    const rows = await store.sessions.find();
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain(first.token);
    const { userId, version } = await sessions.read(first.req);
    expect([String(userId), version]).toEqual([user._id, 3]);

    for (const guess of [rows[0]._id, UNKNOWN_ID, `${first.token}x`, '', undefined, { $gt: '' }]) {
      expect(await sessions.read({ cookies: { [COOKIE]: guess } })).toBeNull();
    }
    expect(await sessions.read({ cookies: {} })).toBeNull();
  });

  it('ends after 8 hours, to the second', async () => {
    const sessions = open();
    const { req } = await signIn(sessions);
    now = new Date(now.getTime() + EIGHT_HOURS - 1000);
    expect(await sessions.read(req)).not.toBeNull();
    now = new Date(now.getTime() + 1000);
    expect(await sessions.read(req)).toBeNull();
  });

  it('really ends at logout, also for somebody who copied the cookie, and for nobody else', async () => {
    const sessions = open();
    const [mine, other] = [await signIn(sessions), await signIn(sessions)];
    const cleared = [];
    await sessions.end(mine.req, { clearCookie: (cookie) => cleared.push(cookie) });
    expect(cleared).toEqual([COOKIE]);
    expect(await sessions.read({ cookies: { ...mine.req.cookies } })).toBeNull();
    expect(await sessions.read(other.req)).not.toBeNull();
  });
});
