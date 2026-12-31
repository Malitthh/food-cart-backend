import { describe, expect, it } from 'vitest';
import { useWorld } from '../support/use-world.js';

const world = useWorld({ now: '2026-03-10T06:00:00Z' });
const moveTo = (moment) => {
  world.time.now = new Date(moment);
};
/** Sessions last 8 hours, so whoever acts on a new day signs in on that day. */
const buyOn = async (moment, basket) => {
  moveTo(moment);
  return (await world.buy(await world.as('customer'), basket)).data;
};
const report = async (query) => (await (await world.as('admin')).get(`/admin/reports/sales?${query}`)).data;

describe('R7 the sales report', () => {
  it('adds up goods and costs, and leaves out cancelled orders and delivery fees', async () => {
    const banana = await world.sell({ name: 'Banana', priceCents: 300_00, costCents: 200_00 });
    const rice = await world.sell({
      name: 'Rice',
      category: 'rice-grains',
      priceCents: 1_000_00,
      costCents: 900_00,
    });
    const now = '2026-03-10T06:05:00Z';
    await buyOn(now, [[banana, 2], [rice, 1]]); // prettier-ignore
    await buyOn(now, [[banana, 1]]);
    const cancelled = await buyOn(now, [[rice, 5]]);
    await world.advance(cancelled, 'cancelled');

    expect(await report('from=2026-03-10&to=2026-03-10')).toEqual({
      incomeCents: 1_900_00,
      costCents: 1_500_00,
      profitCents: 400_00,
      orders: 2,
      averageCents: 950_00,
      byDay: [{ day: '2026-03-10', incomeCents: 1_900_00, orders: 2 }],
      topProducts: [
        { id: rice.id, name: 'Rice', quantity: 1, incomeCents: 1_000_00 },
        { id: banana.id, name: 'Banana', quantity: 3, incomeCents: 900_00 },
      ],
      byCategory: [
        { category: 'rice-grains', incomeCents: 1_000_00 },
        { category: 'fruit', incomeCents: 900_00 },
      ],
    });
  });

  it('puts an order at midnight on the right shop day, and shows empty days', async () => {
    const product = await world.sell({ priceCents: 100_00 });
    await buyOn('2026-03-10T13:59:59Z', [[product, 1]]);
    await buyOn('2026-03-10T14:00:00Z', [[product, 2]]);

    expect((await report('from=2026-03-09&to=2026-03-11')).byDay).toEqual([
      { day: '2026-03-09', incomeCents: 0, orders: 0 },
      { day: '2026-03-10', incomeCents: 100_00, orders: 1 },
      { day: '2026-03-11', incomeCents: 200_00, orders: 1 },
    ]);
    expect((await report('from=2026-03-10&to=2026-03-10')).orders).toBe(1);
  });

  it('shows the last 30 days when no dates are given, and zeros in an empty shop', async () => {
    const data = await report('');
    expect(data).toMatchObject({ incomeCents: 0, orders: 0, averageCents: 0, topProducts: [] });
    expect([data.byDay.length, data.byDay[0].day, data.byDay.at(-1).day]).toEqual([
      30,
      '2026-02-09',
      '2026-03-10',
    ]);
  });

  it.each([
    ['the end before the start', 'from=2026-03-02&to=2026-03-01', 400],
    ['366 days', 'from=2027-01-01&to=2028-01-01', 200],
    ['367 days', 'from=2027-01-01&to=2028-01-02', 400],
    ['a day that does not exist', 'from=2026-02-30', 400],
  ])('checks the dates: %s', async (_name, query, expected) => {
    const { status } = await (await world.as('admin')).get(`/admin/reports/sales?${query}`);
    expect(status).toBe(expected);
  });
});

describe('R7 the staff summary', () => {
  it('counts what waits', async () => {
    const product = await world.sell({ stock: 100 });
    const orders = [];
    for (let count = 0; count < 4; count += 1)
      orders.push(await buyOn('2026-03-10T06:00:00Z', [[product, 1]]));
    await world.advance(orders[0], 'processing');
    await world.advance(orders[1], 'processing', 'shipped');
    await world.advance(orders[2], 'cancelled');

    const { data } = await (await world.as('employee')).get('/staff/summary');

    expect(data).toEqual({ pending: 1, processing: 1, shipped: 1, lowStock: 0, waitingForApproval: 0 });
  });
});
