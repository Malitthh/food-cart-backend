import { loadConfig } from '../src/config.js';
import { newUser } from '../src/schemas/input.js';
import { stopWithMessage } from '../src/listen.js';
import { createServices } from '../src/services/index.js';
import { connectMongoStore } from '../src/store/mongo.js';

/** The API lets only an admin create an admin, so the first one is made here, by whoever runs the server. */
async function createAdmin() {
  const { databaseUrl } = loadConfig(process.env);
  if (!databaseUrl) throw new Error('DATABASE_URL is missing. See .env.example.');
  const { ADMIN_NAME: name, ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  const input = newUser.safeParse({ name, email, password, role: 'admin' });
  if (!input.success) {
    const problems = input.error.issues.map(
      (issue) => `ADMIN_${String(issue.path[0]).toUpperCase()}: ${issue.message}`,
    );
    throw new Error(problems.join('; '));
  }

  const store = await connectMongoStore(databaseUrl);
  try {
    await createServices({ store, clock: () => new Date() }).accounts.createUser(input.data);
  } finally {
    await store.close();
  }
  console.info(`Admin ${input.data.email} created.`);
}

createAdmin().catch(stopWithMessage);
