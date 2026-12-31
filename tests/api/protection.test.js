import { afterEach, describe, expect, it } from 'vitest';
import { PASSWORD, uniqueEmail } from '../support/data.js';
import { createWorld } from '../support/world.js';

let world;
const open = async (options) => {
  world = await createWorld(options);
  return world;
};
afterEach(() => world.close());

describe('R4 the server protects itself', () => {
  it.each([
    ['another website', 'https://evil.example', 403],
    ['a hidden website', 'null', 403],
    ['our own pages', 'http://localhost:3000', 204],
  ])('answers a change from %s', async (_name, origin, expected) => {
    const { guest } = await open();
    const { status } = await guest().send('post', '/auth/logout', { headers: { Origin: origin } });
    expect(status).toBe(expected);
  });

  it('lets another website read public data, but no browser will show it', async () => {
    const { guest } = await open();
    const answer = await guest().send('get', '/products', { headers: { Origin: 'https://evil.example' } });
    expect(answer.status).toBe(200);
    expect(answer.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('hides the details of a fault from the caller and keeps them for the log', async () => {
    const detail = 'connection to db-host-7 lost';
    const breakStore = (store) => ({ ...store, ping: () => Promise.reject(new Error(detail)) });
    const { guest, log } = await open({ breakStore });

    const { status, body } = await guest().get('/health');

    expect(status).toBe(500);
    expect(body).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' },
    });
    expect(log.errors).toHaveLength(1);
    expect(log.errors[0].stack).toContain(detail);
  });

  it.each([
    ['broken JSON', '{"email":'],
    ['a list', '[]'],
    ['more than 20 kB', JSON.stringify({ email: 'x'.repeat(21_000) })],
  ])('refuses %s with 400', async (_name, text) => {
    const { guest, log } = await open();
    const { status, error } = await guest().send('post', '/auth/login', { text });
    expect([status, error.code]).toEqual([400, 'VALIDATION']);
    expect(log.errors).toEqual([]);
  });

  it('refuses a form post, which a website could send without asking', async () => {
    const { guest } = await open();
    const headers = { 'Content-Type': 'text/plain' };
    const text = JSON.stringify({ email: uniqueEmail(), password: PASSWORD });
    expect((await guest().send('post', '/auth/login', { text, headers })).status).toBe(400);
  });

  it('answers an unknown address with a plain 404', async () => {
    const { guest } = await open();
    const { status, error } = await guest().get('/nothing-here');
    expect([status, error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('sends safe headers and does not name its software', async () => {
    const { guest } = await open();
    const { headers } = await guest().get('/health');
    expect(headers.get('x-powered-by')).toBeNull();
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('cache-control')).toBe('no-store');
  });

  it('limits sign-ups from one address', async () => {
    const { guest } = await open({ settings: { signupsPerHour: 2 } });
    const signup = () =>
      guest().post('/auth/signup', { name: 'Jack Turner', email: uniqueEmail(), password: PASSWORD });
    expect([(await signup()).status, (await signup()).status, (await signup()).status]).toEqual([
      201, 201, 429,
    ]);
  });

  it('sends the cookie only over https in production', async () => {
    const { guest } = await open({ settings: { production: true } });
    const body = { name: 'Jack Turner', email: uniqueEmail(), password: PASSWORD };
    expect((await guest().post('/auth/signup', body)).setCookie).toContain('Secure');
  });
});
