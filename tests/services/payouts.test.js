import { describe, expect, it } from 'vitest';
import { idOf, refusal, together, useShop } from '../support/shop.js';

const shop = useShop();
const payouts = () => shop.services.payouts;
const deliver = (order) => shop.advance(order, 'processing', 'shipped', 'delivered');

describe('R13 the money of the farmers', () => {
  async function sold(farmCents, quantity = 1) {
    const [farmer, admin] = [await shop.farmer(), await shop.as('admin')];
    const product = await shop.sell({ farmCents, stock: 50 }, farmer);
    const order = await shop.buy(await shop.as('customer'), [[product, quantity]]);
    const pay = (expectedCents) => payouts().record(admin, idOf(farmer), expectedCents);
    const own = () => payouts().ownEarnings(farmer);
    return { farmer, product, order, pay, own };
  }
  const toPay = async () => (await payouts().list())[0].payCents;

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
    [1_100_00, 5_00],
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

  it('is shown only to the farm that earned it', async () => {
    const { order, own } = await sold(450);
    await deliver(order);
    expect((await payouts().ownEarnings(await shop.farmer())).sales).toEqual([]);
    expect((await own()).sales).toHaveLength(1);
  });
});
