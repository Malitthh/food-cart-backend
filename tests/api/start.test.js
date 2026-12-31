import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../../src/demo-data/seed.js';
import { createClient } from '../support/client.js';

const running = [];
afterEach(() => running.splice(0).forEach((program) => program.kill()));

/** Starts a program like a person does, on a free port and without the settings of this computer. */
function run(file, env = {}) {
  const clean = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: '0', ...env };
  const program = spawn(process.execPath, [file], { env: clean });
  running.push(program);
  const output = { text: '' };
  for (const stream of [program.stdout, program.stderr]) stream.on('data', (chunk) => (output.text += chunk));
  return { program, output };
}

describe('R4 the program refuses an unsafe start', () => {
  it.each([
    ['production without a secret', 'src/server.js', { NODE_ENV: 'production' }, 'JWT_SECRET is required'],
    ['no database', 'src/server.js', {}, 'DATABASE_URL is missing'],
    [
      'the demo in production',
      'src/demo.js',
      { NODE_ENV: 'production', JWT_SECRET: 'k'.repeat(32) },
      'does not run',
    ],
    [
      'an admin with a weak password',
      'scripts/create-admin.js',
      {
        DATABASE_URL: 'mongodb://localhost',
        ADMIN_NAME: 'Olivia Bennett',
        ADMIN_EMAIL: 'o@foodcart.example',
        ADMIN_PASSWORD: 'short',
      },
      'ADMIN_PASSWORD',
    ],
  ])('%s', async (_name, file, env, message) => {
    const { program, output } = run(file, env);
    const [code] = await once(program, 'close');
    expect(code).toBe(1);
    expect(output.text).toContain(message);
    expect(output.text).not.toMatch(/ at .*\.js:\d+/);
  });
});

describe('R8 the demo', () => {
  it('starts with accounts for every role, products and orders', async () => {
    const { program, output } = run('src/demo.js');
    while (!output.text.includes(DEMO_ACCOUNTS.customer)) await once(program.stdout, 'data');
    const [url] = output.text.match(/http:\/\/localhost:\d+/);

    const total = {};
    for (const [role, email] of Object.entries(DEMO_ACCOUNTS)) {
      const client = createClient(url);
      const { data } = await client.post('/auth/login', { email, password: DEMO_PASSWORD });
      expect(data.role).toBe(role);
      const list = {
        admin: '/admin/users',
        employee: '/staff/orders',
        supplier: '/supplier/products',
        customer: '/orders',
      };
      total[role] = (await client.get(list[role])).body.total;
    }

    expect(total.admin).toBe(7);
    for (const count of Object.values(total)) expect(count).toBeGreaterThan(5);
  });
});
