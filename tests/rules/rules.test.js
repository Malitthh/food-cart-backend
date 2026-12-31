import { describe, expect, it } from 'vitest';
import { addDays, dayOf, daysBetween, startOf } from '../../src/rules/days.js';
import { deliveryFor, totalsFor } from '../../src/rules/money.js';
import { ORDER_STATES, canMove } from '../../src/rules/order-states.js';
import { statusAfterEdit } from '../../src/rules/products.js';

describe('R2 money', () => {
  it.each([
    ['nothing to deliver', 0, 0],
    ['one cent of goods', 1, 7_50],
    ['one cent below the limit', 79_99, 7_50],
    ['exactly the limit', 80_00, 0],
    ['one cent above the limit', 80_01, 0],
  ])('charges the right delivery for %s', (_name, goodsCents, fee) => {
    expect(deliveryFor(goodsCents)).toBe(fee);
  });

  it('adds up lines in cents', () => {
    const lines = [
      { priceCents: 10, quantity: 1 },
      { priceCents: 20, quantity: 1 },
      { priceCents: 1_99, quantity: 3 },
    ];
    expect(totalsFor(lines)).toEqual({ goodsCents: 6_27, deliveryCents: 7_50, totalCents: 13_77 });
  });
});

describe('R5 order steps', () => {
  const allowed = [
    'pending>processing',
    'pending>cancelled',
    'processing>shipped',
    'processing>cancelled',
    'shipped>delivered',
  ];
  const all = ORDER_STATES.flatMap((from) => ORDER_STATES.map((to) => [from, to]));

  it.each(all)('%s -> %s is allowed only when the business rules say so', (from, to) => {
    expect(canMove(from, to)).toBe(allowed.includes(`${from}>${to}`));
  });

  it('refuses a state nobody knows', () => {
    expect(canMove('lost', 'delivered')).toBe(false);
  });
});

describe('R6 approval after an edit', () => {
  const approved = { status: 'approved', name: 'Banana', unit: '1 kg', priceCents: 100_00 };

  it.each([
    ['a new price', approved, { priceCents: 100_01 }, 'draft'],
    ['a smaller unit', approved, { unit: '500 g' }, 'draft'],
    ['a new name', approved, { name: 'Mango' }, 'draft'],
    ['the same price sent again', approved, { priceCents: 100_00 }, 'approved'],
    ['a new description', approved, { description: 'Now even fresher' }, 'approved'],
    ['any edit of a rejected one', { ...approved, status: 'rejected' }, { description: 'Better' }, 'draft'],
  ])('%s', (_name, product, changes, status) => {
    expect(statusAfterEdit(product, changes)).toBe(status);
  });
});

describe('R7 shop days', () => {
  it('starts a new day at midnight in Brisbane, not in London', () => {
    expect(dayOf(new Date('2026-03-01T13:59:59Z'))).toBe('2026-03-01');
    expect(dayOf(new Date('2026-03-01T14:00:00Z'))).toBe('2026-03-02');
    expect(startOf('2026-03-02').toISOString()).toBe('2026-03-01T14:00:00.000Z');
  });

  it('counts both ends, also over a leap day and a new year', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-01-02', '2026-01-01')).toEqual([]);
  });
});
