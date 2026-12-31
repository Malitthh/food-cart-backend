import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createLimits } from '../../src/http/guards.js';

const limits = () => createLimits({ signupsPerHour: 2, photosPerHour: 2, requestsPerMinute: 3 });

/** One request through these steps. `status` is how the endpoint would answer if they let it pass. */
async function send(
  steps,
  { ip = '203.0.113.7', user = 'a', email = 'emma@foodcart.example', status = 200 },
) {
  const res = Object.assign(new EventEmitter(), {
    append: () => res,
    setHeader: () => res,
    statusCode: 200,
  });
  const req = {
    ip,
    method: 'POST',
    headers: {},
    body: { email },
    user: { _id: user },
    app: { get: () => 0 },
  };
  for (const step of steps) {
    const error = await new Promise((resolve) => step(req, res, resolve));
    if (error) return error.code ?? error.message;
  }
  res.statusCode = status;
  res.emit('finish');
  res.emit('close');
  // The limiter takes a success off its count a moment later.
  await new Promise(setImmediate);
  return 'ok';
}

async function count(steps, times, how = {}) {
  const answers = [];
  while (answers.length < times) answers.push(await send(steps, how));
  return answers.filter((answer) => answer === 'ok').length;
}

describe('R4 guessing a password', () => {
  it('ends after ten wrong ones for one account from one place', async () => {
    const { login } = limits();
    const wrong = { status: 401 };
    expect(await count(login, 12, wrong)).toBe(10);
    expect(await send(login, { ...wrong, email: ' EMMA@foodcart.example' })).toBe('TOO_MANY_REQUESTS');
    expect(await send(login, { ...wrong, email: 'sam@foodcart.example' })).toBe('ok');
    expect(await send(login, { ...wrong, ip: '203.0.113.8' })).toBe('ok');
  });

  it('ends after a hundred when it goes through many accounts', async () => {
    const { login } = limits();
    let passed = 0;
    for (let index = 0; index < 102; index += 1) {
      if ((await send(login, { status: 401, email: `person${index}@foodcart.example` })) === 'ok')
        passed += 1;
    }
    expect(passed).toBe(100);
  });

  it('does not count somebody who signs in correctly', async () => {
    expect(await count(limits().login, 15)).toBe(15);
  });

  it('ends after ten wrong ones for a password change, wherever the person is', async () => {
    const { password } = limits();
    expect(await count(password, 12, { status: 400 })).toBe(10);
    expect(await send(password, { status: 400, ip: '203.0.113.9' })).toBe('TOO_MANY_REQUESTS');
    expect(await send(password, { status: 400, user: 'b' })).toBe('ok');
  });
});

describe('R4 how often one place may ask', () => {
  it('has a limit for new accounts and for everything together', async () => {
    const { signup, everything } = limits();
    expect([await count(signup, 4), await count([everything], 5)]).toEqual([2, 3]);
    expect(await send(signup, { ip: '203.0.113.9' })).toBe('ok');
  });
});

describe('R15 how many photos one person may send', () => {
  it('has a limit for an hour, for each person', async () => {
    const { photo } = limits();
    expect(await count(photo, 4)).toBe(2);
    expect(await send(photo, { user: 'b' })).toBe('ok');
  });
});
