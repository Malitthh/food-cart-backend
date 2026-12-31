import { describe, expect, it } from 'vitest';
import { PASSWORD, uniqueEmail } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const newUser = (changes) => ({ name: 'Liam Walker', email: uniqueEmail(), password: PASSWORD, ...changes });

describe('R3 the last admin', () => {
  it('cannot be switched off', async () => {
    const admin = await world.as('admin');
    const { status, error } = await admin.patch(`/admin/users/${admin.user.id}`, { active: false });
    expect([status, error.code]).toEqual([409, 'CONFLICT']);
    expect((await admin.get('/me')).status).toBe(200);
  });

  it('is still there after two admins demote each other at the same moment', async () => {
    const admins = [await world.as('admin'), await world.as('admin')];
    const [first, second] = admins;

    const answers = await Promise.all([
      first.patch(`/admin/users/${second.user.id}`, { role: 'employee' }),
      second.patch(`/admin/users/${first.user.id}`, { role: 'employee' }),
    ]);

    // The slower one is refused as the last admin, or already lost the right to ask.
    const [winner, loser] = answers.map((answer) => answer.status).sort();
    expect(winner).toBe(200);
    expect([403, 409]).toContain(loser);
    expect(await world.store.users.count({ role: 'admin', active: true })).toBe(1);
  });

  it('does not count an admin who is switched off', async () => {
    const admin = await world.as('admin');
    const other = await world.as('admin');
    await admin.patch(`/admin/users/${other.user.id}`, { active: false });
    expect((await admin.patch(`/admin/users/${admin.user.id}`, { active: false })).status).toBe(409);
  });
});

describe('R3 roles are given by an admin', () => {
  it('and work at once, without a new login', async () => {
    const admin = await world.as('admin');
    const person = await world.as('customer');
    expect((await person.get('/staff/orders')).status).toBe(403);

    await admin.patch(`/admin/users/${person.user.id}`, { role: 'employee' });

    expect((await person.get('/staff/orders')).status).toBe(200);
    expect((await person.get('/orders')).status).toBe(403);
  });

  it('but never to oneself', async () => {
    const admin = await world.as('admin');
    await world.as('admin');
    const { status, error } = await admin.patch(`/admin/users/${admin.user.id}`, { role: 'customer' });
    expect([status, error.code]).toEqual([403, 'FORBIDDEN']);
  });

  it.each(['customer', 'supplier', 'employee', 'admin'])('can create a %s who can sign in', async (role) => {
    const body = newUser({ role });
    const { status, data } = await (await world.as('admin')).post('/admin/users', body);
    expect([status, data.role]).toEqual([201, role]);
    const login = await world.guest().post('/auth/login', { email: body.email, password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it('cannot create the same email twice or an unknown role', async () => {
    const admin = await world.as('admin');
    const body = newUser({ role: 'supplier' });
    await admin.post('/admin/users', body);
    expect((await admin.post('/admin/users', body)).status).toBe(409);
    expect((await admin.post('/admin/users', newUser({ role: 'owner' }))).status).toBe(400);
  });
});

describe('R4 a switched-off account', () => {
  it('is out at once, and old sessions stay dead when it comes back', async () => {
    const admin = await world.as('admin');
    const person = await world.as('employee');

    await admin.patch(`/admin/users/${person.user.id}`, { active: false });
    expect((await person.get('/me')).status).toBe(401);
    await admin.patch(`/admin/users/${person.user.id}`, { active: true });
    expect((await person.get('/me')).status).toBe(401);
  });
});

describe('R3 the list of accounts', () => {
  it('finds people by role, name and email, without secrets', async () => {
    const admin = await world.as('admin');
    await admin.post('/admin/users', newUser({ role: 'supplier', name: 'Hillside Farm' }));
    const find = async (query) => (await admin.get(`/admin/users?${query}`)).data;

    expect(await find('role=supplier')).toHaveLength(1);
    expect(await find('q=hillside')).toHaveLength(1);
    expect(await find(`q=${encodeURIComponent(admin.user.email)}`)).toHaveLength(1);
    expect(JSON.stringify(await find(''))).not.toMatch(/scrypt|passwordHash|sessionVersion/);
  });
});
