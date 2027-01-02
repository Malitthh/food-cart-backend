import { describe, expect, it } from 'vitest';
import { reportQuery } from '../../src/schemas/input.js';
import { openapi } from '../support/contract.js';
import { COAST, idOf, refusal, useShop } from '../support/shop.js';

const shop = useShop({ now: '2026-03-10T06:00:00Z' });
const reports = () => shop.services.reports;
const buyOn = async (moment, basket) => {
  shop.time.now = new Date(moment);
  return shop.buy(await shop.as('customer'), basket);
};
const report = async (from, to) => reports().sales(reportQuery.parse({ from, to }));

describe('R7 the sales report', () => {
  it('shows where our money comes from, and leaves out cancelled orders', async () => {
    const banana = await shop.sell({ name: 'Banana', farmCents: 200_00 });
    const rice = await shop.sell({ name: 'Rice', category: 'grains-flour', farmCents: 750_00 });
    const now = '2026-03-10T06:05:00Z';
    await buyOn(now, [[banana, 2], [rice, 1]]); // prettier-ignore
    await buyOn(now, [[banana, 1]]);
    await shop.advance(await buyOn(now, [[rice, 5]]), 'cancelled');

    const { topProducts, topFarms, byWarehouse, ...sums } = await report('2026-03-10', '2026-03-10');
    const sold = { goodsCents: 1_620_00, revenueCents: 98_20, orders: 2 };
    expect(sums).toEqual({
      ...sold,
      ...{ farmersCents: 1_350_00, storesCents: 162_00, driversCents: 9_80, paidCents: 1_620_00 },
      ...{ bonusCents: 0, keptCents: 98_20 },
      ...{ deliveryCents: 0, transferCents: 0, plusCents: 0, averageCents: 810_00 },
      byDay: [{ day: '2026-03-10', ...sold }],
      byCategory: [
        { category: 'grains-flour', goodsCents: 900_00 },
        { category: 'fruit', goodsCents: 720_00 },
      ],
      byBuyer: { homesCents: 1_620_00, restaurantsCents: 0 },
    });
    expect(topProducts.map(({ name, quantity, goodsCents }) => [name, quantity, goodsCents])).toEqual([
      ['Rice', 1, 900_00],
      ['Banana', 3, 720_00],
    ]);
    expect(topFarms).toMatchObject([{ name: 'Hillside Farm', goodsCents: 1_620_00 }]);
    expect(byWarehouse).toMatchObject([{ name: 'Brisbane', goodsCents: 1_620_00, orders: 2 }]);
  });

  it('puts an order at midnight on the right shop day, and shows empty days', async () => {
    const product = await shop.sell({ farmCents: 100_00 });
    await buyOn('2026-03-10T13:59:59Z', [[product, 1]]);
    await buyOn('2026-03-10T14:00:00Z', [[product, 2]]);
    expect((await report('2026-03-09', '2026-03-11')).byDay).toEqual([
      { day: '2026-03-09', goodsCents: 0, revenueCents: 0, orders: 0 },
      { day: '2026-03-10', goodsCents: 120_00, revenueCents: 3_10, orders: 1 },
      { day: '2026-03-11', goodsCents: 240_00, revenueCents: 11_10, orders: 1 },
    ]);
    expect((await report('2026-03-10', '2026-03-10')).orders).toBe(1);
  });

  it('shows the last 30 days when no dates are given, and zeros in an empty shop', async () => {
    const { byDay, ...sums } = await report();
    expect(sums).toMatchObject({ goodsCents: 0, keptCents: 0, orders: 0, averageCents: 0, topProducts: [] });
    expect([byDay.length, byDay[0].day, byDay.at(-1).day]).toEqual([30, '2026-02-09', '2026-03-10']);
  });

  it('has 366 days at most, in the right order', async () => {
    expect((await report('2027-01-01', '2028-01-01')).byDay).toHaveLength(366);
    const { details } = await report('2027-01-01', '2028-01-02').catch((error) => error);
    expect(details.fields).toEqual({ from: 'Choose at most 366 days' });
    // The front end reads the limit there.
    expect(openapi.paths['/admin/reports/sales'].get.description).toContain(details.fields.from);
    expect(await refusal(report('2026-03-02', '2026-03-01'))).toEqual(['VALIDATION', 'from']);
  });
});

describe('R7 the staff summary', () => {
  it('counts what waits', async () => {
    const product = await shop.sell({ stock: 100 });
    const orders = [];
    while (orders.length < 4) orders.push(await buyOn('2026-03-10T09:30:00+10:00', [[product, 1]]));
    await shop.advance(orders[0], 'processing');
    await shop.advance(orders[1], 'processing', 'shipped');
    await shop.advance(orders[2], 'cancelled');
    expect(await reports().summary(await shop.as('admin'), {})).toEqual({
      ...{ pending: 1, processing: 1, waitingForGoods: 0, waitingForRun: 1, shipped: 1, driving: 1 },
      ...{ coming: 0, lowStock: 0 },
    });
  });

  it('can look at one warehouse', async () => {
    await buyOn('2026-03-10T06:00:00Z', [[await shop.sell({ stock: 3, lowStockAt: 5 }), 1]]);
    const coast = await shop.warehouse(COAST);
    const admin = await shop.as('admin');
    const waits = async (warehouse, person = admin) => {
      const { pending, lowStock } = await reports().summary(person, { warehouseId: idOf(warehouse) });
      return [pending, lowStock];
    };
    expect([await waits(shop.home), await waits(coast)]).toEqual([[1, 1], [0, 0]]); // prettier-ignore
    // A store that names another one still gets its own numbers.
    const owner = await shop.as('store', { warehouseId: coast._id });
    expect(await waits(shop.home, owner)).toEqual([0, 0]);
  });
});
