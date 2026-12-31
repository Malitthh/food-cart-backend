import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

// The same API tests as `npm test`, now against a real MongoDB with real transactions.
// The tests live in May 2026. MongoDB would delete their sessions as expired, so its cleanup is off.
const args = ['--setParameter', 'ttlMonitorEnabled=false'];
const server = await MongoMemoryReplSet.create({ replSet: { count: 1, args } }).catch((error) => error);

if (server instanceof Error) {
  const message = `
NOT CHECKED: MongoDB cannot start on this computer (${server.message}).
The API tests did not run against the real database. GitHub runs them for every pull request.
`;
  // On a build server a skipped check must never look green. The failed start left a timer, so exit now.
  process.stderr.write(message, () => process.exit(process.env.CI ? 1 : 0));
} else {
  const vitest = ['node_modules/vitest/vitest.mjs', 'run', 'tests/api', 'tests/store'];
  const env = { ...process.env, MONGO_TEST_URL: server.getUri() };
  // Not spawnSync: it would stop this program from reading MongoDB's log, and a full log pipe stops MongoDB.
  const [status] = await once(spawn(process.execPath, vitest, { stdio: 'inherit', env }), 'exit');
  await server.stop();
  process.exitCode = status ?? 1;
}
