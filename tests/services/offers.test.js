import { describe, expect, it } from 'vitest';
import * as input from '../../src/schemas/input.js';
import { UNKNOWN_ID, productInput } from '../support/data.js';
import { PAGE, idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const REASON = 'We need these ourselves';
const offers = () => shop.services.offers;
const products = () => shop.services.products;
const offerTo = (staff, farmId, changes) =>
  offers().create(staff, input.newOffer.parse({ farmId, ...productInput(changes) }));

/** An employee, a farmer, and an offer from one to the other. */
async function propose(changes) {
  const [employee, farmer] = [await shop.as('employee'), await shop.farmer()];
  const offer = await offerTo(employee, idOf(farmer), changes);
  const id = idOf(offer);
  const answer = {
    accept: (more, who = farmer) => offers().accept(who, id, { version: 1, ...more }),
    decline: (more, who = farmer) => offers().decline(who, id, { version: 1, reason: REASON, ...more }),
  };
  const change = (more) => offers().change(employee, id, input.productChange.parse(more));
  const inShop = () =>
    products()
      .getFromShop(id)
      .then(Boolean, () => false);
  return { employee, farmer, offer, id, change, inShop, ...answer };
}

describe('R16 an offer of Buttercup', () => {
  it('is in the shop only after the yes of the farm, and the record of it stays', async () => {
    const { employee, offer, accept, inShop } = await propose();
    expect(offer).toMatchObject({ status: 'offered', farmCents: 3_00, priceCents: 3_60 });
    expect(offer.offer).toMatchObject({ by: { name: employee.name }, at: shop.time.now, version: 1 });
    expect(await inShop()).toBe(false);
    const accepted = await accept();
    expect(accepted).toMatchObject({ status: 'approved', farmCents: 3_00, offer: offer.offer });
    expect(await inShop()).toBe(true);
  });

  it('goes back to staff when the farmer wants another price', async () => {
    const { id, accept, inShop } = await propose();
    const other = await accept({ farmCents: 3_50 });
    expect(other).toMatchObject({ status: 'draft', farmCents: 3_50, priceCents: 4_20 });
    expect(await inShop()).toBe(false);
    await products().approve(id);
    expect(await inShop()).toBe(true);
  });

  it('needs no second look when the farmer sends the same price', async () => {
    const { accept } = await propose();
    expect((await accept({ farmCents: 3_00 })).status).toBe('approved');
  });

  it('keeps the price for many below the price for one', async () => {
    const { accept } = await propose({ bulk: { from: 10, farmCents: 2_50 } });
    expect(await refusal(accept({ farmCents: 2_50 }))).toEqual(['VALIDATION', 'farmCents']);
    expect((await accept({ farmCents: 2_51 })).farmCents).toBe(2_51);
  });

  it('may be declined with a reason, and is asked again after a change', async () => {
    const { accept, decline, change, inShop } = await propose();
    expect(await decline()).toMatchObject({ status: 'declined', rejectionReason: REASON });
    expect(await refusal(accept())).toEqual(['CONFLICT']);
    const better = await change({ farmCents: 4_00 });
    expect(better).toMatchObject({ status: 'offered', rejectionReason: '', offer: { version: 2 } });
    expect(await inShop()).toBe(false);
  });

  it('cannot be put in the shop by staff alone', async () => {
    const { offer, id, decline, inShop } = await propose();
    await expect(products().approve(id)).rejects.toThrow('Only the farm can say yes or no to this offer.');
    expect(await refusal(products().reject(id, REASON))).toEqual(['CONFLICT']);
    await decline();
    expect(await refusal(products().approve(id))).toEqual(['CONFLICT']);
    expect(await refusal(shop.count(offer, 5))).toEqual(['CONFLICT']);
    expect(await inShop()).toBe(false);
  });
});

describe('R16 a yes counts for what the farmer saw', () => {
  it('is refused when the price changed a moment ago', async () => {
    const { accept, decline, change, inShop } = await propose();
    await change({ farmCents: 1_00 });
    expect(await refusal(accept())).toEqual(['CONFLICT']);
    expect(await refusal(decline())).toEqual(['CONFLICT']);
    expect(await inShop()).toBe(false);
    expect((await accept({ version: 2 })).farmCents).toBe(1_00);
  });

  it('must name the version', () => {
    const answers = [input.acceptOffer.safeParse({}), input.declineOffer.safeParse({ reason: REASON })];
    for (const { error } of answers) expect(error.issues.map(({ path }) => path[0])).toEqual(['version']);
  });

  it.each([
    ['two times yes', 'accept', 'accept'],
    ['yes and no', 'accept', 'decline'],
  ])('is given once: %s in overlapping calls', async (_name, first, second) => {
    const offer = await propose();
    expect(await together(offer[first](), offer[second]())).toEqual(['CONFLICT', 'ok']);
  });

  it('is lost when the price changes after the look and before the yes is saved', async () => {
    const { farmer, id, accept, change, inShop } = await propose();
    // As on a slow database: the yes has read the offer, and the change of staff comes in between.
    const { products: rows } = shop.store;
    const read = rows.findOne;
    rows.findOne = async (...args) => {
      const found = await read(...args);
      rows.findOne = read;
      await change({ farmCents: 1_00 });
      return found;
    };
    expect(await refusal(accept())).toEqual(['CONFLICT']);
    expect(await inShop()).toBe(false);
    expect(await products().getOwn(farmer, id)).toMatchObject({ status: 'offered', farmCents: 1_00 });
  });
});

describe('R16 who may touch an offer', () => {
  it('is not staff after the yes, and not the farmer before it', async () => {
    const { farmer, id, accept, change } = await propose();
    expect(await refusal(products().edit(farmer, id, { farmCents: 9_00 }))).toEqual(['CONFLICT']);
    expect(await refusal(products().remove(farmer, id))).toEqual(['CONFLICT']);
    await accept();
    expect(await refusal(change({ farmCents: 1_00 }))).toEqual(['CONFLICT']);
    expect(await refusal(offers().withdraw(id))).toEqual(['CONFLICT']);
    const ours = await products().edit(farmer, id, { description: 'Now it is ours to describe.' });
    expect(ours.description).toBe('Now it is ours to describe.');
  });

  it('is nobody but staff and this one farm', async () => {
    const { farmer, id, accept, decline } = await propose();
    const other = await shop.farmer({ name: 'Rangeview Orchard' });
    expect(await refusal(accept({}, other))).toEqual(['NOT_FOUND']);
    expect(await refusal(decline({}, other))).toEqual(['NOT_FOUND']);
    expect(await refusal(products().getOwn(other, id))).toEqual(['NOT_FOUND']);
    expect((await products().listOwn(other, PAGE)).rows).toEqual([]);

    const query = { ...PAGE, sort: 'name' };
    for (const farm of [undefined, idOf(farmer)]) {
      expect((await products().listShop({ ...query, farm })).rows).toEqual([]);
    }
    expect(await refusal(shop.services.farms.getFromShop(idOf(farmer)))).toEqual(['NOT_FOUND']);
  });

  it('goes away when staff take it back', async () => {
    const { farmer, id } = await propose();
    await offers().withdraw(id);
    expect((await products().listOwn(farmer, PAGE)).rows).toEqual([]);
    expect(await refusal(offers().withdraw(id))).toEqual(['NOT_FOUND']);
  });

  it('is a farm that can answer', async () => {
    const [admin, farmer, newcomer] = [await shop.as('admin'), await shop.farmer(), await shop.as('farmer')];
    expect(await offers().listFarms()).toHaveLength(1);
    await shop.services.users.edit(admin, idOf(farmer), { active: false });
    expect(await offers().listFarms()).toEqual([]);
    for (const farmId of [idOf(farmer), idOf(newcomer), idOf(admin), UNKNOWN_ID]) {
      expect(await refusal(offerTo(admin, farmId))).toEqual(['VALIDATION', 'farmId']);
    }
  });
});
