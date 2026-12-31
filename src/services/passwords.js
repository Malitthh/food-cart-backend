import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 32;

// One of the settings OWASP recommends for scrypt: 32 MB of memory for each guess.
export const STRONG_COST = Object.freeze({ N: 2 ** 15, r: 8, p: 3 });

/** @param {{ N: number, r: number, p: number }} cost */
export function createPasswords(cost = STRONG_COST) {
  const derive = (password, salt, { N, r, p }) =>
    scryptAsync(password, salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r });

  async function hash(password) {
    const salt = randomBytes(16);
    const key = await derive(password, salt, cost);
    return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64'), key.toString('base64')].join('$');
  }

  // The cost is read from the stored text, so old passwords still work after the cost is raised.
  async function matches(password, stored) {
    const [, N, r, p, salt, key] = stored.split('$');
    const found = await derive(password, Buffer.from(salt, 'base64'), {
      N: Number(N),
      r: Number(r),
      p: Number(p),
    });
    return timingSafeEqual(found, Buffer.from(key, 'base64'));
  }

  const decoy = hash(randomBytes(16).toString('hex'));

  /** Does the same slow work when there is no such account, so the time of the answer tells nothing. */
  async function verify(password, stored) {
    const same = await matches(password, stored ?? (await decoy));
    return same && stored !== undefined;
  }

  return { hash, verify };
}
