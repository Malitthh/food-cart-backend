import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { models } from '../../src/models/index.js';
import { connectMongoStore } from '../../src/store/mongo.js';

afterEach(() => {
  vi.restoreAllMocks();
  delete mongoose.connection.db;
});

/** Stands in for the driver. It proves the order of our calls, and nothing about a real MongoDB. */
async function connect({ hello = { setName: 'rs0' } } = {}) {
  const calls = [];
  const session = {
    withTransaction: async (work) => work(),
    endSession: async () => void calls.push('end'),
  };
  const query = (name) => {
    const chain = { session: (own) => (calls.push([name, own === session]), chain), lean: () => chain };
    return Object.assign(chain, { exec: async () => null });
  };
  vi.spyOn(mongoose, 'connect').mockResolvedValue();
  const disconnect = vi.spyOn(mongoose, 'disconnect').mockResolvedValue();
  const admin = () => ({ command: async () => hello });
  mongoose.connection.db = { admin };
  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session);
  for (const [name, Model] of Object.entries(models)) {
    vi.spyOn(Model, 'createIndexes').mockResolvedValue();
    vi.spyOn(Model, 'findOne').mockImplementation(() => query(name));
  }
  return { calls, disconnect, opening: connectMongoStore('mongodb://nowhere.invalid') };
}

describe('R1 a transaction in MongoDB', () => {
  it('starts with a read, because the driver cannot read the error of a change that comes first', async () => {
    const { calls, opening } = await connect();
    const store = await opening;
    const answer = await store.transaction(async (tx) => {
      await tx.products.findOne({});
      return 'done';
    });
    expect(answer).toBe('done');
    expect(calls).toEqual([['counters', true], ['products', true], 'end']); // prettier-ignore
  });

  it('gives its session back when the work fails', async () => {
    const { calls, opening } = await connect();
    const store = await opening;
    const work = () => Promise.reject(new Error('broken'));
    await expect(store.transaction(work)).rejects.toThrow('broken');
    expect(calls.at(-1)).toBe('end');
  });

  it('is needed, so a single server is refused at the start', async () => {
    const { disconnect, opening } = await connect({ hello: {} });
    await expect(opening).rejects.toThrow('MongoDB must run as a replica set');
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
