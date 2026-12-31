import mongoose from 'mongoose';
import { models } from '../models/index.js';

/**
 * MongoDB cuts a long error text, also in the middle of an emoji. The driver then refuses to read the whole
 * answer, and "this name is taken" becomes an error that nobody knows. An insert has no such check in the driver.
 */
const READ_CUT_ERRORS = Object.freeze({ enableUtf8Validation: false });
const CHANGE = Object.freeze({ returnDocument: 'after', runValidators: true, ...READ_CUT_ERRORS });

/** @returns {import('./types.js').Collection} */
function collection(Model, session = null) {
  return {
    find: (filter = {}, { sort = {}, skip = 0, limit = 0 } = {}) =>
      Model.find(filter).sort(sort).skip(skip).limit(limit).session(session).lean().exec(),
    findOne: (filter) => Model.findOne(filter).session(session).lean().exec(),
    count: (filter = {}) => Model.countDocuments(filter).session(session).exec(),
    insert: async (data) => (await new Model(data).save({ session })).toObject(),
    update: (filter, update) =>
      Model.findOneAndUpdate(filter, update, { ...CHANGE, session })
        .lean()
        .exec(),
    remove: (filter) => Model.findOneAndDelete(filter, { session }).lean().exec(),
    aggregate: (pipeline) => Model.aggregate(pipeline).session(session).exec(),
  };
}

const collections = (session) =>
  Object.fromEntries(Object.entries(models).map(([name, Model]) => [name, collection(Model, session)]));

/** @param {string} url @returns {Promise<import('./types.js').Store>} */
export async function connectMongoStore(url) {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  // A single server cannot do transactions, and without them a failed checkout would lose stock.
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    await mongoose.disconnect();
    throw new Error('MongoDB must run as a replica set. MongoDB Atlas does; for a local one see the README.');
  }
  await Promise.all(Object.values(models).map((Model) => Model.createIndexes()));

  return {
    ...collections(null),
    // MongoDB runs the work again after a clash with another writer, so it must have no other side effects.
    transaction: async (work) => {
      const session = await mongoose.startSession();
      try {
        return await session.withTransaction(async () => {
          const tx = collections(session);
          // The driver reads the first answer of a transaction without READ_CUT_ERRORS, so it is never a change.
          await tx.counters.findOne({ _id: 'admins' });
          return work(tx);
        });
      } finally {
        await session.endSession();
      }
    },
    ping: async () => void (await mongoose.connection.db.admin().ping()),
    close: () => mongoose.disconnect(),
  };
}
