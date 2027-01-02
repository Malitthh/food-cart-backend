import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seedDemo } from './demo-data/seed.js';
import { listen, stopWithMessage } from './listen.js';
import { createPasswords } from './services/passwords.js';
import { createMemoryStore } from './store/memory.js';
import { prepareStore } from './store/types.js';

/** A real MongoDB that lives in memory. The first start downloads it. */
async function startMongo() {
  const { MongoMemoryReplSet } = await import('mongodb-memory-server');
  const { connectMongoStore } = await import('./store/mongo.js');
  const database = await MongoMemoryReplSet.create({ replSet: { count: 1 } }).catch((error) => {
    throw new Error(`MongoDB does not run on this computer (${error.message}). Use: npm run demo`);
  });
  const store = await connectMongoStore(database.getUri('foodcart'));
  const close = async () => {
    await store.close();
    await database.stop();
  };
  return { ...store, close };
}

async function start() {
  const settings = loadConfig(process.env);
  // The demo passwords are in the README, so these accounts must never meet real customers.
  if (settings.production) throw new Error('The demo does not run in production. Use: npm start');
  // The data ends with the program, so the key for the papers may end with it too.
  const config = { ...settings, signupsPerHour: 1000, documentKey: randomBytes(32) };
  // Everybody knows the passwords of the demo, so only this computer may reach it.
  const host = '127.0.0.1';

  const mongo = process.argv.includes('--mongo');
  const store = mongo ? await startMongo() : createMemoryStore();
  const passwords = createPasswords();
  await prepareStore(store);
  await seedDemo({ store, passwords, now: new Date(), documentKey: config.documentKey });
  const app = createApp({ store, config, passwords });
  const port = await listen({ app, store, port: config.port, host });

  console.info(`Freshbee API demo: http://localhost:${port}/api/v1/health`);
  console.info(`Data: ${mongo ? 'MongoDB in memory' : 'in-process store'}, new at every start.`);
  console.info(`Password of every demo account: ${DEMO_PASSWORD}`);
  for (const [role, email] of Object.entries(DEMO_ACCOUNTS)) console.info(`  ${role.padEnd(10)} ${email}`);
}

start().catch(stopWithMessage);
