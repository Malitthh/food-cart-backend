import { describe, expect, it } from 'vitest';
import { idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const payouts = () => shop.services.payouts;
const deliver = (order) => shop.advance(order, 'processing', 'shipped', 'delivered');

describe('R13 the money of farms, stores and drivers', () => {
  async function sold(farmCents, quantity = 1) {
    const [farmer, admin] = [await shop.farmer(), await shop.as('admin')];
    const product = await shop.sell({ farmCents, stock: 50 }, farmer);
    const order = await shop.buy(await shop.as('customer'), [[product, quantity]]);
    const pay = (expectedCents) => payouts().record(admin, idOf(farmer), { kind: 'farm', expectedCents });
    const own = () => payouts().ownEarnings(farmer);
    return { farmer, product, order, pay, own };
  }
  const toPay = async () => (await payouts().list()).find(({ payee }) => payee.kind === 'farm').payCents;

  it('is earned at the door, not before, and is the price that the farmer asked', async () => {
    const { order, own } = await sold(450, 2);
    expect(await own()).toMatchObject({ comingCents: 900, unpaidCents: 0 });
    await deliver(order);
    expect(await own()).toMatchObject({ comingCents: 0, unpaidCents: 900 });
  });

  it('is paid once, also when two calls overlap', async () => {
    const { order, pay, own } = await sold(450, 2);
    await deliver(order);
    expect(await together(pay(900), pay(900))).toEqual(['CONFLICT', 'ok']);
    expect(await own()).toMatchObject({ unpaidCents: 0, paidCents: 900 });
  });

  it.each([
    [1_000_00, 0],
    [1_100_00, 2_00],
  ])('has a bonus only above $1,000: %i cents earned', async (cents, bonusCents) => {
    const { order, pay } = await sold(cents / 10, 10);
    await deliver(order);
    expect(await pay(await toPay())).toMatchObject({ bonusCents, cents: cents + bonusCents });
  });

  it('never counts a sale as paid that came after the admin looked', async () => {
    const { product, order, pay, own } = await sold(450, 2);
    await deliver(order);
    const expectedCents = await toPay();
    await deliver(await shop.buy(await shop.as('customer'), [[product, 1]]));
    expect(await refusal(pay(expectedCents))).toEqual(['PAYOUT_CHANGED']);
    expect(await own()).toMatchObject({ unpaidCents: 1350, paidCents: 0 });
  });

  it('goes to everybody who did something for the order, and what is left is ours', async () => {
    const { order } = await sold(450, 2);
    const person = await shop.as('driver');
    await shop.advance(order, 'processing');
    const planned = await shop.planRun([order], { driver: person });
    expect(await payouts().ownEarnings(person)).toMatchObject({ comingCents: 4_90, unpaidCents: 0 });
    await shop.services.runs.start(person, idOf(planned.run));
    for (const kind of ['warehouse', 'home']) await shop.finishStops(planned, kind);
    const rows = (await payouts().list()).map(({ payee, payCents }) => [payee.kind, payee.name, payCents]);
    expect(rows).toEqual([
      ['farm', 'Hillside Farm', 9_00],
      ['driver', person.name, 4_90],
      ['store', 'Brisbane', 1_08],
    ]);
    const owner = await shop.as('store');
    expect(await payouts().ownEarnings(owner)).toMatchObject({ comingCents: 0, unpaidCents: 1_08 });
  });

  it('pays a store and a driver without a bonus, and nobody under a wrong name', async () => {
    await deliver((await sold(20_000, 10)).order);
    const admin = await shop.as('admin');
    const record = (kind, expectedCents) => payouts().record(admin, idOf(shop.home), { kind, expectedCents });
    expect(await refusal(record('farm', 240_00))).toEqual(['NOT_FOUND']);
    expect(await record('store', 240_00)).toMatchObject({ kind: 'store', cents: 240_00, bonusCents: 0 });
    expect(await refusal(record('store', 240_00))).toEqual(['CONFLICT']);
  });

  it('is shown only to the farm that earned it', async () => {
    const { order, own } = await sold(450);
    await deliver(order);
    expect((await payouts().ownEarnings(await shop.farmer())).sales).toEqual([]);
    expect((await own()).sales).toHaveLength(1);
  });
});
