import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { listen, stopWithMessage } from './listen.js';
import { connectMongoStore } from './store/mongo.js';
import { prepareStore } from './store/types.js';

async function start() {
  const config = loadConfig(process.env);
  if (!config.databaseUrl)
    throw new Error('DATABASE_URL is missing. To look around first, use: npm run demo');
  const store = await connectMongoStore(config.databaseUrl);
  await prepareStore(store);
  const port = await listen({ app: createApp({ store, config }), store, port: config.port });
  console.info(`Food Cart API: http://localhost:${port}/api/v1/health`);
}

start().catch(stopWithMessage);
