import { Aggregator, Query, update as applyUpdate } from 'mingo';
import { models } from '../models/index.js';
import { duplicateKeyError } from './types.js';

const names = Object.keys(models);

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  // Dates and ids hold hidden state that freezing cannot protect, and ids refuse to be frozen.
  if (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Only lists and plain objects are copied. Dates and ids are replaced by an update, never changed. */
function copyOf(value) {
  if (Array.isArray(value)) return value.map(copyOf);
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, copyOf(inner)]));
}

/** Runs the data through the Mongoose schema, so both stores accept and refuse the same documents. */
async function toRow(Model, data) {
  const document = new Model(data);
  await document.validate();
  return deepFreeze(document.toObject());
}

// Asked once, not for every row: Mongoose works through the whole schema each time.
const UNIQUE = new Map(
  names.map((name) => [
    name,
    [
      ['_id'],
      ...models[name].schema
        .indexes()
        .filter(([, options]) => options.unique)
        .map(([fields]) => Object.keys(fields)),
    ],
  ]),
);

const read = (row, path) => String(path.split('.').reduce((value, key) => value?.[key], row));
const keyOf = (row, fields) => JSON.stringify(fields.map((path) => read(row, path)));

/** `before` is the row that changes. A key that stays the same cannot collide with a new one. */
function refuseDuplicates(name, rows, candidate, before = null) {
  for (const fields of UNIQUE.get(name)) {
    const key = keyOf(candidate, fields);
    if (before && keyOf(before, fields) === key) continue;
    if (rows.some((row) => keyOf(row, fields) === key)) throw duplicateKeyError(fields);
  }
}

/** One collection of a snapshot. Rows are never changed, only replaced, so a snapshot can share them. */
function collection(snapshot, name) {
  const Model = models[name];
  const query = (filter) => new Query(Model.find(filter).cast(Model));
  const first = (filter) => query(filter).find(snapshot[name]).limit(1).all()[0] ?? null;
  const others = (row) => snapshot[name].filter((other) => other !== row);

  return {
    find: async (filter = {}, { sort, skip = 0, limit = 0 } = {}) => {
      const cursor = query(filter).find(snapshot[name]);
      if (sort) cursor.sort(sort);
      const rows = cursor.all();
      return rows.slice(skip, limit === 0 ? undefined : skip + limit);
    },
    findOne: async (filter) => first(filter),
    count: async (filter = {}) => query(filter).find(snapshot[name]).all().length,
    insert: async (data) => {
      const row = await toRow(Model, data);
      refuseDuplicates(name, snapshot[name], row);
      snapshot[name] = [...snapshot[name], row];
      return row;
    },
    update: async (filter, update) => {
      const row = first(filter);
      if (!row) return null;
      const copy = copyOf(row);
      applyUpdate(copy, update);
      const changed = await toRow(Model, copy);
      refuseDuplicates(name, others(row), changed, row);
      snapshot[name] = snapshot[name].map((other) => (other === row ? changed : other));
      return changed;
    },
    remove: async (filter) => {
      const row = first(filter);
      if (row) snapshot[name] = others(row);
      return row;
    },
    aggregate: async (pipeline) => new Aggregator(pipeline).run(snapshot[name]),
  };
}

const collections = (snapshot) => Object.fromEntries(names.map((name) => [name, collection(snapshot, name)]));

/**
 * A database inside the program, for the demo and fast tests. Data is gone when it stops.
 * Writers wait for each other: each works on its own copy, which replaces the data only if all went well.
 * @returns {import('./types.js').Store}
 */
export function createMemoryStore() {
  let data = Object.fromEntries(names.map((name) => [name, []]));
  let lastWriter = Promise.resolve();

  function transaction(work) {
    const turn = lastWriter.then(async () => {
      const copy = { ...data };
      const result = await work(collections(copy));
      data = copy;
      return result;
    });
    lastWriter = turn.catch(() => undefined);
    return turn;
  }

  const readers = ['find', 'findOne', 'count', 'aggregate'];
  const writers = ['insert', 'update', 'remove'];
  const outside = (name) => ({
    ...Object.fromEntries(
      readers.map((method) => [method, (...args) => collection(data, name)[method](...args)]),
    ),
    ...Object.fromEntries(
      writers.map((method) => [method, (...args) => transaction((tx) => tx[name][method](...args))]),
    ),
  });

  return {
    ...Object.fromEntries(names.map((name) => [name, outside(name)])),
    transaction,
    ping: async () => undefined,
    close: async () => undefined,
  };
}
