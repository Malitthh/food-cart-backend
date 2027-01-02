import { describe, expect, it } from 'vitest';
import { APPLICANTS, ROLES } from '../../src/access.js';
import { memberView, userView } from '../../src/http/views.js';
import * as input from '../../src/schemas/input.js';
import { PASSWORD, addressInput, uniqueEmail } from '../support/data.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const accounts = () => shop.services.accounts;
const users = () => shop.services.users;
const signupInput = (changes) => ({
  name: 'Grace Mitchell',
  email: uniqueEmail(),
  password: PASSWORD,
  ...changes,
});
const signup = async (changes) => accounts().signup(input.signup.parse(signupInput(changes)));
const login = async (email, password = PASSWORD) => accounts().login({ email, password });
const problems = (schema, value) =>
  schema.safeParse(value).error?.issues.map(({ path, keys }) => keys?.[0] ?? path.join('.')) ?? [];

describe('R4 sign-up', () => {
  it('makes a customer, and writes the email in small letters', async () => {
    const user = await signup({ email: ' Grace@FoodCart.example ' });
    expect(user).toMatchObject({ email: 'grace@foodcart.example', role: 'customer', active: true });
  });

  it.each(ROLES)('lets a %s in at once only when an admin need not decide', async (as) => {
    const isOpen = as !== 'admin';
    expect(problems(input.signup, signupInput({ as }))).toEqual(isOpen ? [] : ['as']);
    if (isOpen) expect(await signup({ as })).toMatchObject({ role: as, approved: as === 'customer' });
  });

  it.each(['role', 'active', 'sessionVersion', 'passwordHash'])('never takes the field %s', (field) => {
    expect(problems(input.signup, signupInput({ [field]: 'admin' }))).toEqual([field]);
  });

  it('refuses an email that is taken, also in capitals and in overlapping calls', async () => {
    const { email } = signupInput();
    const works = [signup({ email }), signup({ email: email.toUpperCase() })];
    expect(await together(...works)).toEqual(['CONFLICT', 'ok']);
  });

  it.each([
    ['11 letters', 'river-boats', false],
    ['12 letters', 'river-boats2', true],
    ['128 letters', 'abcdefgh'.repeat(16), true],
    ['129 letters', `${'abcdefgh'.repeat(16)}x`, false],
    ['one letter again and again', 'a'.repeat(20), false],
    ['a first guess with extras', 'Password-2026!', false],
    ['the own name', 'mitchell-river-boats', false],
    ['the own email', 'gmitch.shop-and-more', false],
    ['four words', 'copper kettle under snow', true],
  ])('checks how easy a password is to guess: %s', async (_name, password, isFine) => {
    const own = signupInput({ password, email: 'gmitch.shop@foodcart.example' });
    const inForm = problems(input.signup, own);
    const answer =
      inForm.length > 0
        ? inForm
        : await signup(own).then(
            () => [],
            ({ details }) => Object.keys(details.fields),
          );
    expect(answer).toEqual(isFine ? [] : ['password']);
  });
});

describe('R4 login', () => {
  it('says the same about a wrong password, an unknown email and a switched-off account', async () => {
    const [user, off] = [await shop.as('customer'), await shop.as('customer')];
    await users().edit(await shop.as('admin'), idOf(off), { active: false });
    const wrong = [[user.email, 'Wrong-password-1'], [uniqueEmail()], [off.email]];
    for (const sent of wrong) {
      const { code, message } = await login(...sent).catch((error) => error);
      expect([code, message]).toEqual(['WRONG_LOGIN', 'The email or the password is not right.']);
    }
    expect(idOf(await login(user.email))).toBe(idOf(user));
  });

  it.each([
    ['email', { email: { $gt: '' }, password: PASSWORD }],
    ['password', { email: 'admin@foodcart.example', password: { $ne: null } }],
  ])('refuses a database command as %s', (field, sent) => {
    expect(problems(input.login, sent)).toEqual([field]);
  });
});

describe('R4 an open session', () => {
  const find = ({ _id, sessionVersion }) =>
    accounts().findBySession({ userId: _id, version: sessionVersion });

  it('ends everywhere else when the password changes', async () => {
    const user = await shop.as('customer');
    const wrong = accounts().changePassword(user, { current: 'Wrong-one', next: 'copper-kettle-9' });
    expect(await refusal(wrong)).toEqual(['VALIDATION', 'current']);
    expect(idOf(await find(user))).toBe(idOf(user));

    const changed = await accounts().changePassword(user, { current: PASSWORD, next: 'copper-kettle-9' });

    expect(await find(user)).toBeNull();
    expect(idOf(await find(changed))).toBe(idOf(user));
    expect(await refusal(login(user.email))).toEqual(['WRONG_LOGIN']);
    expect(idOf(await login(user.email, 'copper-kettle-9'))).toBe(idOf(user));
  });

  it('ends when the account is switched off, and stays dead when it comes back', async () => {
    const [admin, user] = [await shop.as('admin'), await shop.as('driver')];
    await users().edit(admin, idOf(user), { active: false });
    expect(await find(user)).toBeNull();
    await users().edit(admin, idOf(user), { active: true });
    expect(await find(user)).toBeNull();
  });
});

describe('R4 the own profile', () => {
  it('has a name, a phone and an address, which may be empty', async () => {
    const user = await shop.as('farmer');
    const save = async (changes) => accounts().updateProfile(user, input.profile.parse(changes));
    const changes = { name: 'Hillside Farm', phone: '', address: addressInput() };
    expect(await save(changes)).toMatchObject(changes);
    expect(await save({ address: null })).toMatchObject({ name: 'Hillside Farm', address: null });
  });

  it.each(['role', 'email', 'passwordHash', 'plus', 'active'])('never changes the %s', (field) => {
    expect(problems(input.profile, { name: 'Emma Clarke', [field]: 'admin' })).toEqual([field]);
  });
});

describe('R3 the last admin', () => {
  it('cannot be switched off, and one who is switched off does not count', async () => {
    const [admin, other] = [await shop.as('admin'), await shop.as('admin')];
    await users().edit(admin, idOf(other), { active: false });
    expect(await refusal(users().edit(admin, idOf(admin), { active: false }))).toEqual(['CONFLICT']);
  });

  it('is still there after two admins demote each other in overlapping calls', async () => {
    const [first, second] = [await shop.as('admin'), await shop.as('admin')];
    const demote = (by, who) => users().edit(by, idOf(who), { role: 'customer' });
    expect(await together(demote(first, second), demote(second, first))).toEqual(['CONFLICT', 'ok']);
    expect(await shop.store.users.count({ role: 'admin', active: true })).toBe(1);
  });
});

describe('R3 roles are given by an admin', () => {
  it('but never to oneself', async () => {
    const [admin] = [await shop.as('admin'), await shop.as('admin')];
    expect(await refusal(users().edit(admin, idOf(admin), { role: 'customer' }))).toEqual(['FORBIDDEN']);
  });

  it.each(['customer', 'admin'])('who can create a %s that can sign in', async (role) => {
    const email = uniqueEmail();
    const sent = { name: 'Liam Walker', email, password: PASSWORD, role };
    const user = await users().create(input.newUser.parse(sent));
    expect([user.role, idOf(await login(email))]).toEqual([role, idOf(user)]);
    expect(await refusal(users().create(input.newUser.parse(sent)))).toEqual(['CONFLICT']);
    for (const wrong of ['owner', ...APPLICANTS]) {
      expect(problems(input.newUser, { ...sent, role: wrong })).toEqual(['role']);
    }
    expect(problems(input.newUser, { ...sent, password: 'short' })).toEqual(['password']);
  });

  it('who finds people by role, name and email', async () => {
    const admin = await shop.as('admin');
    const farmer = await shop.farmer();
    await accounts().updateProfile(farmer, { name: 'Rangeview Orchard' });
    const find = async (query) => (await users().list({ ...PAGE, ...query })).rows;
    expect(await find({ role: 'farmer' })).toHaveLength(1);
    expect(await find({ q: 'rangeview' })).toHaveLength(1);
    expect(await find({ q: admin.email })).toHaveLength(1);
    expect(await find({ q: '.*' })).toEqual([]);
  });
});

describe('R4 what leaves the server about an account', () => {
  it('has no password and no session', async () => {
    const user = { ...(await shop.as('admin')), newSecret: 'x' };
    for (const view of [userView(user), memberView(user)]) {
      expect(JSON.stringify(view)).toContain(user.email);
      expect(JSON.stringify(view)).not.toMatch(/scrypt|passwordHash|sessionVersion|newSecret/);
    }
  });
});
