import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isDuplicate, prepareStore } from '../../src/store/types.js';
import { openStore } from '../support/shop.js';

// Both stores make these promises. Here only the store in the program is checked, not a real MongoDB.
let store;
beforeEach(async () => {
  store = await openStore();
});
afterEach(() => store.close());

const vehicle = (changes) => ({
  warehouseId: 'a'.repeat(24),
  plate: 'WP-1',
  make: 'Suzuki',
  model: 'Every',
  type: 'van',
  status: 'free',
  ...changes,
});

describe('R1 the store keeps data whole', () => {
  it('undoes every change when a transaction fails half way', async () => {
    await store.vehicles.insert(vehicle());
    const work = store.transaction(async (tx) => {
      await tx.vehicles.update({ plate: 'WP-1' }, { $set: { status: 'off-road' } });
      await tx.vehicles.insert(vehicle({ plate: 'WP-2' }));
      throw new Error('power cut');
    });

    await expect(work).rejects.toThrow('power cut');
    expect(await store.vehicles.find({}, { sort: { plate: 1 } })).toMatchObject([
      { plate: 'WP-1', status: 'free' },
    ]);
  });

  it('shows changes to others only after the transaction', async () => {
    await store.transaction(async (tx) => {
      await tx.vehicles.insert(vehicle());
      expect(await tx.vehicles.count()).toBe(1);
      expect(await store.vehicles.count()).toBe(0);
    });
    expect(await store.vehicles.count()).toBe(1);
  });

  it('loses no step when many writers change one number', async () => {
    const steps = Array.from({ length: 20 }, () =>
      store.counters.update({ _id: 'admins' }, { $inc: { value: 1 } }),
    );
    const values = (await Promise.all(steps)).map((counter) => counter.value);
    expect(new Set(values).size).toBe(20);
    expect((await store.counters.findOne({ _id: 'admins' })).value).toBe(20);
  });

  it('refuses a second row with the same unique value', async () => {
    await store.vehicles.insert(vehicle());
    const second = await store.vehicles.insert(vehicle({ plate: 'WP-2' }));
    const inserted = await store.vehicles.insert(vehicle()).catch((error) => error);
    const changed = await store.vehicles
      .update({ _id: second._id }, { $set: { plate: 'WP-1' } })
      .catch((e) => e);
    expect([isDuplicate(inserted), isDuplicate(changed)]).toEqual([true, true]);
  });

  // Whatever the place where MongoDB cuts its error text, one of these four has an emoji there.
  it.each(['', 'a', 'aa', 'aaa'])('knows a long value with emojis again, after "%s"', async (start) => {
    const plate = start + '🍎'.repeat(60);
    await store.vehicles.insert(vehicle({ plate }));
    const { _id } = await store.vehicles.insert(vehicle({ plate: 'WP-2' }));
    const change = { $set: { plate } };
    const alone = await store.vehicles.update({ _id }, change).catch((error) => error);
    const together = await store
      .transaction((tx) => tx.vehicles.update({ _id }, change))
      .catch((error) => error);
    expect([alone, together].map(isDuplicate)).toEqual([true, true]);
  });

  it('refuses data that does not fit the model', async () => {
    await expect(store.vehicles.insert(vehicle({ type: 'boat' }))).rejects.toThrow('boat');
    await expect(store.vehicles.insert(vehicle({ wings: 2 }))).rejects.toThrow('wings');
  });

  it('keeps its counters when the server starts again', async () => {
    await store.counters.update({ _id: 'admins' }, { $inc: { value: 7 } });
    await prepareStore(store);
    expect((await store.counters.findOne({ _id: 'admins' })).value).toBe(7);
  });
});
