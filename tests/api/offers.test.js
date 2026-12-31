import { describe, expect, it } from 'vitest';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const REASON = 'We need these ourselves';

/** An employee, a farmer, and an offer from one to the other. */
async function propose(changes) {
  const [employee, farmer] = [await world.as('employee'), await world.farmer()];
  const body = { farmId: farmer.user.id, ...productInput(changes) };
  const { status, data: offer } = await employee.post('/staff/products', body);
  expect(status).toBe(201);
  const answer = (who, name, more = {}) =>
    who.post(`/farm/products/${offer.id}/${name}`, { version: offer.offer.version, ...more });
  const inShop = async () => (await world.guest().get(`/products/${offer.id}`)).status === 200;
  return { employee, farmer, offer, answer, inShop };
}

describe('R16 an offer of Pipcart', () => {
  it('is in the shop only after the yes of the farm, and the record of it stays', async () => {
    const { farmer, offer, answer, inShop } = await propose();
    expect(offer).toMatchObject({ status: 'offered', farmCents: 3_00, priceCents: 3_60 });
    const seen = { by: null, at: world.time.now.toISOString(), version: 1 };
    expect(offer.offer).toEqual({ ...seen, by: { name: 'Test employee' } });
    expect((await farmer.get('/farm/products?status=offered')).data).toEqual([{ ...offer, offer: seen }]);
    expect(await inShop()).toBe(false);

    const { data } = await answer(farmer, 'accept');

    expect(data).toMatchObject({ status: 'approved', farmCents: 3_00, offer: seen });
    expect(await inShop()).toBe(true);
  });

  it('goes back to staff when the farmer wants another price', async () => {
    const { employee, farmer, offer, answer, inShop } = await propose();
    const { data } = await answer(farmer, 'accept', { farmCents: 3_50 });
    expect(data).toMatchObject({ status: 'draft', farmCents: 3_50, priceCents: 4_20 });
    expect(await inShop()).toBe(false);
    await employee.post(`/staff/products/${offer.id}/approve`);
    expect(await inShop()).toBe(true);
  });

  it('needs no second look when the farmer sends the same price', async () => {
    const { farmer, answer } = await propose();
    expect((await answer(farmer, 'accept', { farmCents: 3_00 })).data.status).toBe('approved');
  });

  it('keeps the price for many below the price for one', async () => {
    const { farmer, answer } = await propose({ bulk: { from: 10, farmCents: 2_50 } });
    const low = await answer(farmer, 'accept', { farmCents: 2_50 });
    expect([low.status, Object.keys(low.error.fields)]).toEqual([400, ['farmCents']]);
    expect((await answer(farmer, 'accept', { farmCents: 2_51 })).status).toBe(200);
  });

  it('may be declined with a reason, and is asked again after a change', async () => {
    const { employee, farmer, offer, answer, inShop } = await propose();
    const { data: declined } = await answer(farmer, 'decline', { reason: REASON });
    expect(declined).toMatchObject({ status: 'declined', rejectionReason: REASON });
    expect((await answer(farmer, 'accept')).status).toBe(409);

    const { data: better } = await employee.patch(`/staff/products/${offer.id}`, { farmCents: 4_00 });

    expect(better).toMatchObject({ status: 'offered', rejectionReason: '', offer: { version: 2 } });
    expect(await inShop()).toBe(false);
  });

  it('cannot be put in the shop by staff alone', async () => {
    const { employee, farmer, offer, answer, inShop } = await propose();
    const approve = () => employee.post(`/staff/products/${offer.id}/approve`);
    expect((await approve()).error.message).toBe('Only the farm can say yes or no to this offer.');
    expect((await employee.post(`/staff/products/${offer.id}/reject`, { reason: REASON })).status).toBe(409);
    await answer(farmer, 'decline', { reason: REASON });
    expect([(await approve()).status, await inShop()]).toEqual([409, false]);
    expect((await world.count(offer, 5)).status).toBe(409);
  });
});

describe('R16 a yes counts for what the farmer saw', () => {
  it('is refused when the price changed a moment ago', async () => {
    const { employee, farmer, offer, answer, inShop } = await propose();
    await employee.patch(`/staff/products/${offer.id}`, { farmCents: 1_00 });
    const late = await answer(farmer, 'accept');
    expect([late.status, late.error.code, await inShop()]).toEqual([409, 'CONFLICT', false]);
    expect((await answer(farmer, 'decline', { reason: REASON })).status).toBe(409);
    expect((await answer(farmer, 'accept', { version: 2 })).data.farmCents).toBe(1_00);
  });

  it('must name the version', async () => {
    const { farmer, answer } = await propose();
    const answers = [
      await answer(farmer, 'accept', { version: undefined }),
      await answer(farmer, 'decline', { version: undefined, reason: REASON }),
    ];
    for (const { status, error } of answers) {
      expect([status, Object.keys(error.fields)]).toEqual([400, ['version']]);
    }
  });

  it.each([
    ['two times yes', ['accept', {}], ['accept', {}]],
    ['yes and no', ['accept', {}], ['decline', { reason: REASON }]],
  ])('is given once: %s at the same moment', async (_name, ...both) => {
    const { farmer, answer } = await propose();
    const answers = await Promise.all(both.map(([name, more]) => answer(farmer, name, more)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('is lost when the price changes after the look and before the yes is saved', async () => {
    const { employee, farmer, offer, answer, inShop } = await propose();
    // As on a slow database: the yes has read the offer, and the change of staff comes in between.
    const { products } = world.store;
    const read = products.findOne;
    products.findOne = async (...args) => {
      const found = await read(...args);
      products.findOne = read;
      await employee.patch(`/staff/products/${offer.id}`, { farmCents: 1_00 });
      return found;
    };
    const { status } = await answer(farmer, 'accept');
    expect([status, await inShop()]).toEqual([409, false]);
    const { data } = await farmer.get(`/farm/products/${offer.id}`);
    expect([data.status, data.farmCents]).toEqual(['offered', 1_00]);
  });
});

describe('R16 who may touch an offer', () => {
  it('is not staff after the yes, and not the farmer before it', async () => {
    const { employee, farmer, offer, answer } = await propose();
    const own = `/farm/products/${offer.id}`;
    expect((await farmer.patch(own, { farmCents: 9_00 })).status).toBe(409);
    expect((await farmer.delete(own)).status).toBe(409);
    await answer(farmer, 'accept');
    const theirs = `/staff/products/${offer.id}`;
    expect((await employee.patch(theirs, { farmCents: 1_00 })).status).toBe(409);
    expect((await employee.delete(theirs)).status).toBe(409);
    expect((await farmer.patch(own, { description: 'Now it is ours to describe.' })).status).toBe(200);
  });

  it('is nobody but staff and this one farm', async () => {
    const { farmer, offer, answer } = await propose();
    const other = await world.farmer({ name: 'Rangeview Orchard' });
    for (const name of ['accept', 'decline']) {
      expect((await answer(other, name, name === 'decline' ? { reason: REASON } : {})).status).toBe(404);
    }
    expect((await other.get(`/farm/products/${offer.id}`)).status).toBe(404);
    expect((await other.get('/farm/products')).data).toEqual([]);
    const people = [
      farmer,
      other,
      await world.as('customer'),
      await world.restaurant(),
      await world.as('driver'),
    ];
    for (const person of [world.guest(), ...people]) {
      expect((await person.get('/products')).data).toEqual([]);
      expect((await person.get(`/products?farm=${farmer.user.id}`)).data).toEqual([]);
      expect((await person.get(`/products/${offer.id}`)).status).toBe(404);
      expect((await person.get(`/farms/${farmer.user.id}`)).status).toBe(404);
    }
  });

  it('goes away when staff take it back', async () => {
    const { employee, farmer, offer } = await propose();
    expect((await employee.delete(`/staff/products/${offer.id}`)).status).toBe(204);
    expect((await farmer.get('/farm/products')).data).toEqual([]);
    expect((await employee.delete(`/staff/products/${offer.id}`)).status).toBe(404);
  });

  it('is a farm that can answer', async () => {
    const [admin, farmer, newcomer] = [
      await world.as('admin'),
      await world.farmer(),
      await world.as('farmer'),
    ];
    const farms = async () => (await admin.get('/staff/farms')).data;
    const { id } = farmer.user;
    expect(await farms()).toEqual([{ id, name: 'Hillside Farm', town: 'New Farm' }]);
    await admin.patch(`/admin/users/${id}`, { active: false });
    expect(await farms()).toEqual([]);
    for (const farmId of [id, newcomer.user.id, admin.user.id, UNKNOWN_ID]) {
      const { status, error } = await admin.post('/staff/products', { farmId, ...productInput() });
      expect([status, Object.keys(error.fields)]).toEqual([400, ['farmId']]);
    }
  });
});
