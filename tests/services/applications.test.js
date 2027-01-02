import { describe, expect, it } from 'vitest';
import { createSafe } from '../../src/services/safe.js';
import { CAR_PAPERS, PAPERS, applicant, detailsOf, newcomer } from '../support/applicants.js';
import { PASSWORD, UNKNOWN_ID } from '../support/data.js';
import { SECRETS, jpeg, phonePhoto } from '../support/pictures.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const applications = () => shop.services.applications;
const VAN = { ride: 'van', plate: '582 VAN', make: 'Suzuki', model: 'Every' };

/** Sent, and read by an admin. */
async function sent(role, more) {
  const { user, document } = await applicant(shop, role, more);
  await applications().send(user);
  const admin = await shop.as('admin');
  const { version } = await applications().get(idOf(user));
  const approve = (seen = version) => applications().approve(admin, idOf(user), seen);
  const giveBack = (reason = 'Too dark', seen = version) =>
    applications().giveBack(admin, idOf(user), { version: seen, reason });
  return { user, document, admin, version, approve, giveBack };
}
const approved = async (role, more) => {
  const all = await sent(role, more);
  await all.approve();
  return { ...all, user: await shop.fresh(all.user) };
};
const newsOf = async (user) => (await shop.services.notices.list(user)).rows.map(({ kind }) => kind);

describe('R18 the way in', () => {
  it.each(Object.keys(PAPERS))('is open for a %s only after the yes of an admin', async (role) => {
    const { user, approve, admin } = await sent(role);
    expect((await shop.fresh(user)).approved).toBe(false);
    expect(await newsOf(admin)).toEqual([]);
    const done = await approve();
    expect(done).toMatchObject({ status: 'approved', decidedBy: { name: admin.name } });
    expect((await shop.fresh(user)).approved).toBe(true);
    expect(await newsOf(await shop.fresh(user))).toEqual(['application-approved']);
    expect(await refusal(approve())).toEqual(['CONFLICT']);
  });

  it('makes of a store the nearest one for the people around it', async () => {
    const { user } = await approved('store');
    const warehouse = await shop.store.warehouses.findOne({ _id: user.warehouseId });
    expect(warehouse).toMatchObject({ name: 'Riverside Fresh', town: 'New Farm', active: true });
  });

  it('gives a driver the own vehicle, and somebody on foot none', async () => {
    const { user } = await approved('driver', { details: VAN, papers: CAR_PAPERS });
    expect(user).toMatchObject({ ride: 'van', base: { town: 'New Farm' } });
    const own = { driverId: user._id, plate: '582 VAN', type: 'van', status: 'free' };
    expect(await shop.store.vehicles.find()).toMatchObject([own]);
    expect((await approved('driver')).user.ride).toBe('foot');
    expect(await shop.store.vehicles.count()).toBe(1);
  });

  it('opens the farm page and the bulk prices with the checked details', async () => {
    const { user: farmer } = await approved('farmer');
    expect(await shop.store.farms.findOne({ _id: farmer._id })).toMatchObject({ name: 'Hillside Farm' });
    const { user: restaurant } = await approved('restaurant');
    expect(restaurant.business).toMatchObject({ name: 'The Copper Pan', abn: '51824753556' });
    expect(restaurant.address).toMatchObject({ line1: '52 Example Lane', city: 'New Farm' });
  });

  it('is closed for a store that has the name of another one, and for a plate that is taken', async () => {
    await approved('store');
    const second = await applicant(shop, 'store');
    expect(await refusal(applications().send(second.user))).toEqual(['VALIDATION', 'name']);
    await approved('driver', { details: VAN, papers: CAR_PAPERS });
    const { user, approve } = await sent('driver', { details: VAN, papers: CAR_PAPERS });
    expect(await refusal(approve())).toEqual(['CONFLICT']);
    expect((await shop.fresh(user)).approved).toBe(false);
  });

  it('is not for somebody who was switched off meanwhile', async () => {
    const { user, admin, approve } = await sent('farmer');
    await shop.services.users.edit(admin, idOf(user), { active: false });
    expect(await refusal(approve())).toEqual(['CONFLICT']);
  });
});

describe('R18 what an admin decides about', () => {
  it('is complete: a missing paper is named', async () => {
    const { user } = await applicant(shop, 'store', { papers: [] });
    const fields = ['documents.store-photo', 'documents.insurance'];
    expect(await refusal(applications().send(user))).toEqual(['VALIDATION', ...fields]);
    expect(await refusal(applications().send(await newcomer(shop, 'store')))).toEqual(['CONFLICT']);
  });

  it('is exactly what the admin read, and not a newer version', async () => {
    const { user, version, approve } = await sent('farmer');
    await applications().takeBack(user);
    expect(await refusal(approve())).toEqual(['CONFLICT']);
    await applications().saveDetails(user, 'farmer', detailsOf('farmer', { name: 'Other Farm' }));
    await applications().send(user);
    expect(await refusal(approve(version))).toEqual(['CONFLICT']);
    expect((await approve(version + 1)).status).toBe('approved');
  });

  it('cannot change while it is being read', async () => {
    const { user, document } = await sent('farmer');
    const details = detailsOf('farmer');
    expect(await refusal(applications().saveDetails(user, 'farmer', details))).toEqual(['CONFLICT']);
    const paper = applications().addDocument(user, PAPERS.farmer[0], await jpeg());
    expect(await refusal(paper)).toEqual(['CONFLICT']);
    expect(await refusal(applications().removeDocument(user, document))).toEqual(['CONFLICT']);
  });

  it('is decided once: a yes, a no and a change of mind in overlapping calls', async () => {
    const { user, approve, giveBack } = await sent('farmer');
    const answers = await together(approve(), giveBack(), applications().takeBack(user));
    expect(answers.filter((answer) => answer === 'ok')).toHaveLength(1);
    const { status } = await applications().get(idOf(user));
    expect((await shop.fresh(user)).approved).toBe(status === 'approved');
  });

  it('comes back with a reason, and can be sent again', async () => {
    const { user, giveBack } = await sent('restaurant');
    await giveBack('We cannot read the date');
    const own = await applications().getOwn(user);
    expect(own).toMatchObject({ status: 'returned', message: 'We cannot read the date' });
    expect(await newsOf(user)).toEqual(['application-returned']);
    expect(await applications().send(user)).toMatchObject({ status: 'sent', message: '', version: 2 });
  });

  it('is refused when a paper ran out while it waited', async () => {
    const { approve } = await sent('farmer', { papers: [{ kind: 'insurance', expires: '2026-05-02' }] });
    shop.time.now = new Date('2026-05-03T09:30:00+10:00');
    expect(await refusal(approve())).toEqual(['CONFLICT']);
  });

  it('holds no paper that is not asked for any more', async () => {
    const { user } = await applicant(shop, 'driver', { details: VAN, papers: CAR_PAPERS });
    await applications().saveDetails(user, 'driver', detailsOf('driver'));
    await applications().addDocument(user, PAPERS.driver[0], await jpeg());
    expect(await shop.store.applicationFiles.count()).toBe(5);
    const { documents } = await applications().send(user);
    expect(documents.map(({ kind }) => kind)).toEqual(['photo-id']);
    expect(await shop.store.applicationFiles.count()).toBe(1);
  });
});

describe('R18 papers after the yes', () => {
  it('are renewed by the partner, seen by an admin, and the work goes on', async () => {
    const { user } = await approved('farmer');
    const admin = await shop.as('admin');
    const newer = { kind: 'insurance', expires: '2028-04-30' };
    await applications().addDocument(user, newer, await jpeg());
    expect(await newsOf(admin)).toEqual(['application-sent']);
    expect((await shop.fresh(user)).approved).toBe(true);
    const { version, status } = await applications().get(idOf(user));
    expect(status).toBe('sent');
    await applications().approve(admin, idOf(user), version);
    expect(await shop.store.farms.count()).toBe(1);
  });

  it('cannot disappear, and the checked details stay', async () => {
    const { user } = await approved('farmer');
    const [{ id }] = (await applications().getOwn(user)).documents;
    expect(await refusal(applications().removeDocument(user, id))).toEqual(['CONFLICT']);
    const other = applications().saveDetails(user, 'farmer', detailsOf('farmer', { name: 'Other Farm' }));
    expect(await refusal(other)).toEqual(['CONFLICT']);
  });

  it.each([
    ['30 days', '2026-05-31', 1],
    ['31 days', '2026-06-01', 0],
  ])('warn an admin %s before they run out', async (_name, expires, expected) => {
    await approved('farmer', { papers: [{ kind: 'insurance', expires }] });
    expect((await applications().count()).expiring).toBe(expected);
    expect((await applications().list({ ...PAGE, expiring: true })).total).toBe(expected);
  });

  it.each([
    ['yesterday', '2026-04-30', false],
    ['today', '2026-05-01', true],
    ['in 15 years', '2041-05-12', true],
    ['later than that', '2041-05-13', false],
  ])('are valid until %s', async (_name, expires, isFine) => {
    const { user } = await applicant(shop, 'farmer', { papers: [] });
    const work = applications().addDocument(user, { kind: 'insurance', expires }, await jpeg());
    expect(isFine ? (await work).problems : await refusal(work)).toEqual(
      isFine ? {} : ['VALIDATION', 'expires'],
    );
  });
});

describe('R18 the papers of a person', () => {
  it('are for the owner and an admin, and for nobody else', async () => {
    const { user, document } = await applicant(shop, 'driver');
    const other = (await applicant(shop, 'driver')).user;
    expect((await applications().readOwnFile(user, document)).length).toBeGreaterThan(0);
    expect((await applications().readAnyFile(document)).length).toBeGreaterThan(0);
    expect(await refusal(applications().readOwnFile(other, document))).toEqual(['NOT_FOUND']);
    expect(await refusal(applications().removeDocument(other, document))).toEqual(['NOT_FOUND']);
    expect(await refusal(applications().setExpiry(other, document, '2027-01-01'))).toEqual(['NOT_FOUND']);
    expect(await refusal(applications().readAnyFile(UNKNOWN_ID))).toEqual(['NOT_FOUND']);
  });

  it('lie locked in the database, without the place where the photo was taken', async () => {
    const { user } = await applicant(shop, 'driver', { papers: [] });
    await applications().addDocument(user, PAPERS.driver[0], await phonePhoto());
    const [{ _id, bytes }] = await shop.store.applicationFiles.find();
    const stored = Buffer.from(bytes.buffer ?? bytes);
    expect(stored.includes('WEBP')).toBe(false);
    const opened = await applications().readOwnFile(user, _id);
    expect(opened.includes('WEBP')).toBe(true);
    for (const secret of SECRETS) expect(opened.includes(secret)).toBe(false);
  });

  it('open only with the right key, for the right row, and unchanged', () => {
    const [safe, other] = [createSafe(Buffer.alloc(32, 1)), createSafe(Buffer.alloc(32, 2))];
    const locked = safe.lock(Buffer.from('my licence'), 'row-1');
    expect(safe.open(locked, 'row-1').toString()).toBe('my licence');
    expect(safe.lock(Buffer.from('my licence'), 'row-1').equals(locked)).toBe(false);
    expect(() => other.open(locked, 'row-1')).toThrow();
    expect(() => safe.open(locked, 'row-2')).toThrow();
    for (const index of [0, 12, locked.length - 1]) {
      const changed = Buffer.from(locked);
      changed[index] ^= 1;
      expect(() => safe.open(changed, 'row-1')).toThrow();
    }
  });

  it('are replaced and removed for real', async () => {
    const { user, document } = await applicant(shop, 'driver');
    const again = await applications().addDocument(user, { kind: 'photo-id' }, await jpeg());
    // The day that was typed once stays.
    expect(again.documents).toMatchObject([{ kind: 'photo-id', expires: PAPERS.driver[0].expires }]);
    expect(await refusal(applications().readOwnFile(user, document))).toEqual(['NOT_FOUND']);
    await applications().removeDocument(user, again.documents[0].id);
    expect(await shop.store.applicationFiles.count()).toBe(0);
  });

  it('go when a restaurant closes the account', async () => {
    const { user } = await approved('restaurant');
    await shop.services.closing.close(user, { password: PASSWORD });
    const { applications: rows, applicationFiles, notices } = shop.store;
    expect(await Promise.all([rows, applicationFiles, notices].map((table) => table.count()))).toEqual([
      0, 0, 0,
    ]);
  });

  it('are only those that we ask this person for', async () => {
    const { user } = await applicant(shop, 'driver');
    const work = applications().addDocument(user, { kind: 'food-licence' }, await jpeg());
    expect(await refusal(work)).toEqual(['VALIDATION', 'kind']);
    const early = applications().addDocument(await newcomer(shop, 'driver'), PAPERS.driver[0], await jpeg());
    expect(await refusal(early)).toEqual(['CONFLICT']);
    const wrong = applications().saveDetails(user, 'farmer', detailsOf('farmer'));
    expect(await refusal(wrong)).toEqual(['FORBIDDEN']);
  });
});

describe('R18 the list for an admin', () => {
  it('has who waits longest first, and finds people by name, email, role and state', async () => {
    const { user: first } = await sent('farmer');
    shop.time.now = new Date(shop.time.now.getTime() + 60_000);
    const { user: second } = await sent('store');
    await applicant(shop, 'driver');
    const find = async (query) => (await applications().list({ ...PAGE, ...query })).rows.map(idOf);
    expect(await find({ status: 'sent' })).toEqual([first, second].map(idOf));
    expect(await find({ role: 'store' })).toEqual([idOf(second)]);
    expect(await find({ q: 'hillside' })).toEqual([idOf(first)]);
    expect(await find({ q: second.email })).toEqual([idOf(second)]);
    expect(await find({ q: '.*' })).toEqual([]);
    expect(await applications().count()).toEqual({ waiting: 2, expiring: 0 });
  });
});
