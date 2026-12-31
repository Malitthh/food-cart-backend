import { describe, expect, it } from 'vitest';
import { COOKIE } from '../../src/http/session.js';
import { PASSWORD, addressInput, uniqueEmail } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const EIGHT_HOURS = 8 * 60 * 60 * 1000;
const signup = (changes) => ({
  name: 'Grace Mitchell',
  email: uniqueEmail(),
  password: PASSWORD,
  ...changes,
});

describe('R4 sign-up', () => {
  it('makes a customer and signs them in', async () => {
    const guest = world.guest();
    const { status, data } = await guest.post('/auth/signup', signup({ email: ' Grace@FoodCart.example ' }));

    expect(status).toBe(201);
    expect(data).toMatchObject({ email: 'grace@foodcart.example', role: 'customer', active: true });
    expect((await guest.get('/me')).data).toEqual(data);
  });

  it.each(['customer', 'restaurant', 'farmer'])('lets everybody join as a %s', async (as) => {
    expect((await world.guest().post('/auth/signup', signup({ as }))).data.role).toBe(as);
  });

  it.each(['driver', 'employee', 'admin'])(
    'lets nobody join as %s: that is a decision of an admin',
    async (as) => {
      const { status, error } = await world.guest().post('/auth/signup', signup({ as }));
      expect([status, Object.keys(error.fields)]).toEqual([400, ['as']]);
      expect(await world.store.users.count()).toBe(0);
    },
  );

  it.each(['role', 'active', 'sessionVersion'])(
    'refuses the field %s and makes no account',
    async (field) => {
      const body = signup({ [field]: 'admin' });
      const { status, error } = await world.guest().post('/auth/signup', body);
      expect(status).toBe(400);
      expect(error.fields).toEqual({ [field]: 'This field is not allowed here' });
      expect(await world.store.users.count()).toBe(0);
    },
  );

  it('refuses an email that is taken, also in capitals and at the same moment', async () => {
    const body = signup();
    const answers = await Promise.all([
      world.guest().post('/auth/signup', body),
      world.guest().post('/auth/signup', { ...body, email: body.email.toUpperCase() }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
  });

  it.each([
    ['11 letters', 'river-boats', 400],
    ['12 letters', 'river-boats2', 201],
    ['128 letters', 'abcdefgh'.repeat(16), 201],
    ['129 letters', `${'abcdefgh'.repeat(16)}x`, 400],
    ['one letter again and again', 'a'.repeat(20), 400],
    ['a first guess with extras', 'Password-2026!', 400],
    ['the own name', 'mitchell-river-boats', 400],
    ['the own email', 'gmitch.shop-and-more', 400],
    ['four words', 'copper kettle under snow', 201],
  ])('checks how easy a password is to guess: %s', async (_name, password, expected) => {
    const body = signup({ password, email: 'gmitch.shop@foodcart.example' });
    const { status, error } = await world.guest().post('/auth/signup', body);
    expect(status).toBe(expected);
    if (expected === 400) expect(Object.keys(error.fields)).toEqual(['password']);
  });

  it('explains every wrong field in plain words', async () => {
    const { error } = await world.guest().post('/auth/signup', { name: 'Al', email: 'nobody', password: 5 });
    expect(error.fields).toEqual({
      name: 'Use at least 3 characters',
      email: 'Enter a valid email address',
      password: 'Must be of the type string',
    });
  });
});

describe('R4 login', () => {
  it('gives the same answer for a wrong password, an unknown email and a switched-off account', async () => {
    const { user } = await world.as('customer');
    const off = await world.as('customer');
    await (await world.as('admin')).patch(`/admin/users/${off.user.id}`, { active: false });
    const login = (email, password) => world.guest().post('/auth/login', { email, password });

    const answers = [
      await login(user.email, 'Wrong-password-1'),
      await login(uniqueEmail(), PASSWORD),
      await login(off.user.email, PASSWORD),
    ];

    for (const { status, body } of answers) {
      expect(status).toBe(401);
      expect(body).toEqual({
        error: { code: 'WRONG_LOGIN', message: 'The email or the password is not right.' },
      });
    }
  });

  it.each([
    ['email', { email: { $gt: '' }, password: PASSWORD }],
    ['password', { email: 'admin@foodcart.example', password: { $ne: null } }],
  ])('refuses a database command as %s', async (field, body) => {
    await world.as('admin');
    const { status, error } = await world.guest().post('/auth/login', body);
    expect(status).toBe(400);
    expect(Object.keys(error.fields)).toEqual([field]);
  });

  it('stops after 10 wrong passwords for one account, and lets others in', async () => {
    const { user } = await world.as('customer');
    const { user: other } = await world.as('customer');
    const login = (email, password) => world.guest().post('/auth/login', { email, password });
    for (let count = 0; count < 10; count += 1)
      expect((await login(user.email, 'Wrong-one')).status).toBe(401);

    const blocked = await login(user.email, PASSWORD);

    expect([blocked.status, blocked.error.code]).toEqual([429, 'TOO_MANY_REQUESTS']);
    expect((await login(other.email, PASSWORD)).status).toBe(200);
  });

  it('does not count correct logins', async () => {
    const { user } = await world.as('customer');
    for (let count = 0; count < 12; count += 1) {
      const { status } = await world.guest().post('/auth/login', { email: user.email, password: PASSWORD });
      expect(status).toBe(200);
    }
  });
});

describe('R4 the session', () => {
  it('lives in a cookie that scripts cannot read, never in the body', async () => {
    const { user } = await world.as('customer');
    const { setCookie, body } = await world
      .guest()
      .post('/auth/login', { email: user.email, password: PASSWORD });
    const token = setCookie.split(';')[0].split('=')[1];

    expect(setCookie).toMatch(new RegExp(`^${COOKIE}=`));
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Max-Age=28800');
    expect(setCookie).not.toContain('Secure');
    expect(JSON.stringify(body)).not.toContain(token);
  });

  it('ends after 8 hours', async () => {
    world.time.now = new Date('2026-05-01T08:00:00Z');
    const client = await world.as('customer');
    world.time.now = new Date(world.time.now.getTime() + EIGHT_HOURS - 1000);
    expect((await client.get('/me')).status).toBe(200);
    world.time.now = new Date(world.time.now.getTime() + 1000);
    expect((await client.get('/me')).status).toBe(401);
  });

  it('holds a random number, and the database only its hash', async () => {
    const { jar, user } = await world.as('admin');
    const token = jar.cookie.split('=')[1];
    const [row, ...more] = await world.store.sessions.find();
    expect(token).toMatch(/^[\w-]{43}$/);
    expect([String(row.userId), more]).toEqual([user.id, []]);
    expect(JSON.stringify(row)).not.toContain(token);

    for (const guess of [row._id, user.id, `${token}x`, '']) {
      const thief = world.guest();
      thief.jar.cookie = `${COOKIE}=${guess}`;
      expect((await thief.get('/me')).status).toBe(401);
    }
  });

  it('really ends at logout, also for somebody who copied the cookie', async () => {
    const client = await world.as('customer');
    const thief = world.guest();
    thief.jar.cookie = client.jar.cookie;
    expect((await thief.get('/me')).status).toBe(200);

    expect((await client.post('/auth/logout')).status).toBe(204);

    expect([(await client.get('/me')).status, (await thief.get('/me')).status]).toEqual([401, 401]);
  });

  it('ends everywhere else when the password changes', async () => {
    const here = await world.as('customer');
    const there = world.guest();
    await there.post('/auth/login', { email: here.user.email, password: PASSWORD });

    const change = await here.post('/me/password', { current: PASSWORD, next: 'copper-kettle-9' });

    expect(change.status).toBe(204);
    expect((await here.get('/me')).status).toBe(200);
    expect((await there.get('/me')).status).toBe(401);
    const login = (password) => world.guest().post('/auth/login', { email: here.user.email, password });
    expect((await login(PASSWORD)).status).toBe(401);
    expect((await login('copper-kettle-9')).status).toBe(200);
  });

  it('stops guessing of the current password', async () => {
    const client = await world.as('customer');
    const guess = () => client.post('/me/password', { current: 'Wrong-one', next: 'copper-kettle-9' });
    const first = await guess();
    expect(first.error.fields).toEqual({ current: 'This is not your current password' });
    for (let count = 0; count < 9; count += 1) await guess();
    expect((await guess()).status).toBe(429);
  });
});

describe('R4 the own profile', () => {
  it('saves name, phone and address, and an empty address', async () => {
    const client = await world.as('farmer');
    const changes = { name: 'Hillside Farm', phone: '', address: addressInput() };
    expect((await client.patch('/me', changes)).data).toMatchObject(changes);
    expect((await client.patch('/me', { address: null })).data).toMatchObject({
      name: 'Hillside Farm',
      address: null,
    });
  });

  it.each([
    ['0491 570 006', 200],
    ['+61 491 570 006', 200],
    ['0491 5700', 400],
    ['0491 570 006 call me', 400],
  ])('checks the phone number %s', async (phone, expected) => {
    expect((await (await world.as('customer')).patch('/me', { phone })).status).toBe(expected);
  });

  it.each([
    ['role', { role: 'admin' }],
    ['email', { email: 'other@foodcart.example' }],
    ['passwordHash', { passwordHash: 'x' }],
    ['nothing', {}],
  ])('refuses to change %s', async (_name, changes) => {
    const client = await world.as('customer');
    expect((await client.patch('/me', changes)).status).toBe(400);
    expect((await client.get('/me')).data).toEqual(client.user);
  });
});
