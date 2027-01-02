import { describe, expect, it } from 'vitest';
import { addDays, dayOf, daysBetween, startOf } from '../../src/rules/days.js';
import { hoursBefore } from '../../src/rules/delivery.js';
import {
  bonusFor,
  deliveryFor,
  driverFor,
  goodsOf,
  reachFor,
  totalsFor,
  transferFor,
} from '../../src/rules/money.js';
import { ORDER_STATES, canMove } from '../../src/rules/order-states.js';
import { bulkOffer, shopPrice } from '../../src/rules/prices.js';
import { statusAfterEdit } from '../../src/rules/products.js';
import { planHomes } from '../../src/rules/route.js';
import { findWays, nightsFor, supplyDay } from '../../src/rules/ways.js';

describe('R2 money', () => {
  it.each([
    ['nothing to deliver', 0, { km: 40 }, 0],
    ['a home next door', 1, { km: 0 }, 4_90],
    ['the last km of the start price', 20_00, { km: 20 }, 4_90],
    ['one km more', 20_00, { km: 21 }, 5_90],
    ['one cent below the limit', 79_99, { km: 20 }, 4_90],
    ['exactly the limit', 80_00, { km: 20 }, 0],
    ['a large order far away: only the km after 20', 300_00, { km: 21 }, 1_00],
    ['the farthest restaurant', 300_00, { km: 150 }, 130_00],
    ['a Plus member one cent below their limit', 39_99, { km: 0, plus: true }, 4_90],
    ['a Plus member at their limit', 40_00, { km: 0, plus: true }, 0],
  ])('charges the right delivery for %s', (_name, goodsCents, way, fee) => {
    expect(deliveryFor(goodsCents, way)).toBe(fee);
  });

  it.each([
    [0, 4_90],
    [20, 4_90],
    [21, 5_90],
  ])('gives the driver the whole fee for %i km, also when the buyer pays nothing', (km, fee) => {
    expect(driverFor(km)).toBe(fee);
  });

  it.each([
    ['a guest', null, 500_00, 20],
    ['a home', { role: 'customer' }, 500_00, 20],
    ['a restaurant one cent below the limit', { role: 'restaurant' }, 299_99, 20],
    ['a restaurant at the limit', { role: 'restaurant' }, 300_00, 150],
  ])('comes as far as it pays off for %s', (_name, buyer, goodsCents, km) => {
    expect(reachFor(buyer, goodsCents)).toBe(km);
  });

  it.each([
    ['a basket of $50', { priceCents: 50_00, farmCents: 41_67 }, [41_67, 5_00, 3_33]],
    ['a basket of $80', { priceCents: 80_00, farmCents: 66_67 }, [66_67, 8_00, 5_33]],
    ['a bulk order of $110', { priceCents: 110_00, farmCents: 100_00, bulk: true }, [100_00, 5_50, 4_50]],
  ])('splits %s between the farm, the store and us', (_name, line, [farm, store, rest]) => {
    const { goodsCents, farmersCents, storeCents } = goodsOf([{ ...line, quantity: 1 }]);
    expect([farmersCents, storeCents, goodsCents - farmersCents - storeCents]).toEqual([farm, store, rest]);
  });

  it.each([
    [null, 0],
    [84, 3_68],
    [194, 5_88],
  ])('charges for moving goods over %s km', (km, fee) => {
    expect(transferFor(km)).toBe(fee);
  });

  it('adds up everything a customer pays', () => {
    const lines = [
      { priceCents: 10, farmCents: 8, quantity: 1 },
      { priceCents: 20, farmCents: 15, quantity: 1 },
      { priceCents: 1_99, farmCents: 1_60, quantity: 3 },
    ];
    expect(goodsOf(lines)).toEqual({ goodsCents: 6_27, farmersCents: 5_03, storeCents: 63 });
    expect(totalsFor(6_27, { km: 21, transferKm: 84, plusCents: 9_90 })).toEqual({
      deliveryCents: 5_90,
      transferCents: 3_68,
      plusCents: 9_90,
      totalCents: 25_75,
    });
  });

  it.each([
    [1_000_00, 0],
    [1_000_50, 1],
    [3_000_00, 40_00],
  ])('gives a farm that earned %i cents a bonus of %i', (earned, bonus) => {
    expect(bonusFor(earned)).toBe(bonus);
  });

  it.each([
    [50, 60],
    [3_00, 3_60],
    [4_04, 4_85],
  ])('puts our share on %i cents for the farmer', (farmCents, priceCents) => {
    expect(shopPrice(farmCents)).toBe(priceCents);
  });

  it('takes a smaller share from restaurants', () => {
    expect(bulkOffer({ from: 10, farmCents: 3_00 }).priceCents).toBe(3_30);
    expect(bulkOffer(null)).toBeNull();
  });
});

describe('R9 the way of the food', () => {
  const at = (id, lng) => ({ id, name: id, town: id, lat: -27, lng });
  const home = { lat: -27, lng: 153 };
  const [near, next, far] = [at('near', 153.1), at('next', 153.5), at('far', 156)];
  const basket = [
    { productId: 'milk', quantity: 2 },
    { productId: 'eggs', quantity: 1 },
  ];
  const ways = (stock, warehouses = [far, next, near], reachKm = 150) => {
    const stockOf = (id, product) => stock[id]?.[product] ?? 0;
    const found = findWays(basket, warehouses, home, stockOf, reachKm);
    return {
      ...found,
      ways: found.ways.map(({ kind, warehouse, from }) => [kind, warehouse.id, from?.id ?? null]),
    };
  };
  const full = { milk: 2, eggs: 1 };

  it('is straight from the nearest warehouse when it has everything', () => {
    expect(ways({ near: full, next: full }).ways).toEqual([['near', 'near', null]]);
  });

  it('offers the next one, or a transfer of only what is missing', () => {
    const found = ways({ near: { milk: 2 }, next: full });
    expect(found.missing).toEqual([{ productId: 'eggs', quantity: 1 }]);
    expect(found.ways).toEqual([['next', 'next', null], ['transfer', 'near', 'next']]); // prettier-ignore
  });

  it('brings goods also from a city that is too far for a delivery', () => {
    expect(ways({ near: { milk: 1 }, far: full }).ways).toEqual([['transfer', 'near', 'far']]);
  });

  it('never puts one order together from three places', () => {
    expect(ways({ next: { milk: 2 }, far: { eggs: 1 } }).ways).toEqual([]);
  });

  it('ends where the reach of this basket ends', () => {
    expect(ways({ far: full }, [far])).toEqual({ nearest: null, missing: [], ways: [] });
    expect(ways({ near: { milk: 2 }, next: full }, [next, near], 20).ways).toEqual([
      ['transfer', 'near', 'next'],
    ]);
  });

  it.each([
    ['Friday', '2026-05-01', 84, '2026-05-04'],
    ['Sunday', '2026-05-03', 84, '2026-05-04'],
    ['Monday', '2026-05-04', 84, '2026-05-06'],
    ['Tuesday, from far away', '2026-05-05', 190, '2026-05-08'],
  ])('brings goods from another store with the next shared truck: asked on a %s', (_name, today, km, day) => {
    expect(supplyDay(today, km)).toBe(day);
  });

  it.each([
    [null, 0],
    [7, 1],
    [150, 1],
    [151, 2],
  ])('takes %s km in %i nights', (km, nights) => {
    expect(nightsFor(km)).toBe(nights);
  });

  it.each([
    [0, 2],
    [50, 2],
    [51, 4],
    [100, 4],
    [150, 6],
  ])('closes the list for a home %i km away %i hours before', (km, hours) => {
    expect(hoursBefore(km)).toBe(hours);
  });

  it('visits the nearest home first, and then the nearest from there', () => {
    const stops = [at('c', 153.9), at('a', 153.2), at('b', 153.4)];
    expect(planHomes(near, stops).map(({ id }) => id)).toEqual(['a', 'b', 'c']);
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
  const approved = { status: 'approved', name: 'Banana', unit: '1 kg', farmCents: 100_00 };

  it.each([
    ['a new price', approved, { farmCents: 100_01 }, 'draft'],
    ['a smaller unit', approved, { unit: '500 g' }, 'draft'],
    ['a new name', approved, { name: 'Mango' }, 'draft'],
    ['the same price sent again', approved, { farmCents: 100_00 }, 'approved'],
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
