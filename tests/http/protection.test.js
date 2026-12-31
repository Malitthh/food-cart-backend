import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { AppError, conflict } from '../../src/errors.js';
import { errorHandler } from '../../src/http/errors.js';
import { onlyFromOurPages } from '../../src/http/guards.js';
import { onlyAFewAtOnce, readPicture } from '../../src/http/uploads.js';
import { PHOTO_TYPES } from '../../src/rules/photos.js';

/** The code that a step hands on, or "ok". */
function ask(step, req, res = {}) {
  let answer = 'never called on';
  step(req, res, (error) => (answer = error?.code ?? 'ok'));
  return answer;
}

describe('R4 a change from another website', () => {
  const guard = onlyFromOurPages(['http://localhost:3000']);
  it.each([
    ['POST', 'https://evil.example', 'FORBIDDEN'],
    ['DELETE', 'null', 'FORBIDDEN'],
    ['PATCH', 'http://localhost:3000.evil.example', 'FORBIDDEN'],
    ['PUT', '', 'FORBIDDEN'],
    ['POST', 'http://localhost:3000', 'ok'],
    ['POST', undefined, 'ok'],
    ['GET', 'https://evil.example', 'ok'],
  ])('%s from %s', (method, origin, expected) => {
    expect(ask(guard, { method, headers: { origin } })).toBe(expected);
  });
});

describe('R4 an error', () => {
  function send(error) {
    const logged = [];
    const sent = {};
    const res = {
      status: (status) => Object.assign(res, { sent: Object.assign(sent, { status }) }),
      json: (body) => Object.assign(sent, { body }),
    };
    errorHandler({ error: (entry) => logged.push(entry) })(error, { method: 'GET', path: '/x' }, res);
    return { ...sent, logged };
  }

  it('that nobody planned hides its details from the caller, and keeps them for the log', () => {
    const { status, body, logged } = send(new Error('db-host-7 lost while saving emma@foodcart.example'));
    expect(status).toBe(500);
    expect(body).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' },
    });
    expect(logged).toHaveLength(1);
    expect(logged[0].stack).toContain('db-host-7 lost');
    expect(logged[0].stack).not.toContain('emma@');
  });

  it('that we planned says what happened, and is no news for the log', () => {
    const details = { fields: { name: 'Use 3 to 60 characters' } };
    const wrong = send(new AppError('VALIDATION', 'Please check the form.', details));
    expect([wrong.status, wrong.body.error]).toEqual([
      400,
      { code: 'VALIDATION', message: 'Please check the form.', ...details },
    ]);
    expect([send(conflict('Too late.')).status, wrong.logged]).toEqual([409, []]);
  });

  it('of Express about the request is a 400 without its words', () => {
    const broken = Object.assign(new Error('Unexpected token at db-host-7'), { status: 400 });
    const large = Object.assign(new Error('large'), { status: 413, type: 'entity.too.large' });
    expect(send(broken).body.error).toEqual({
      code: 'VALIDATION',
      message: 'The request cannot be read.',
    });
    expect([send(large).status, send(large).body.error.message]).toEqual([400, 'The request is too large.']);
  });
});

describe('R15 how many uploads may be on their way', () => {
  const start = (guard, _id) => {
    const res = new EventEmitter();
    return { answer: ask(guard, { user: { _id } }, res), end: () => res.emit('close') };
  };

  it('is two for one person here, and three for everybody together', () => {
    const guard = onlyAFewAtOnce({ perPerson: 2, everybody: 3 });
    const [first] = [start(guard, 'a'), start(guard, 'a')];
    expect(start(guard, 'a').answer).toBe('TOO_MANY_REQUESTS');
    expect(start(guard, 'b').answer).toBe('ok');
    expect(start(guard, 'c').answer).toBe('TOO_MANY_REQUESTS');
    first.end();
    expect(start(guard, 'c').answer).toBe('ok');
    expect(start(guard, 'a').answer).toBe('TOO_MANY_REQUESTS');
  });
});

describe('R15 the body of an upload', () => {
  const MOST = 8 * 1024 * 1024;
  const read = readPicture(PHOTO_TYPES);

  /** What is read of a body with these headers: its size, or the message for the field. */
  function send(size, { type = 'image/jpeg', ...headers } = {}) {
    const req = Object.assign(Readable.from([Buffer.alloc(size, 1)]), {
      headers: { 'content-type': type, 'content-length': String(size), ...headers },
    });
    return new Promise((resolve) => {
      read(req, {}, (error) =>
        resolve(error ? (error.details?.fields.photo ?? error.status) : req.body.length),
      );
    });
  }

  it('may have 8 MB and not one byte more', async () => {
    expect(await send(MOST)).toBe(MOST);
    expect(await send(MOST + 1)).toBe('Use a picture of at most 8 MB');
  });

  it.each([
    ['nothing', 0, {}],
    ['a type we do not take', 10, { type: 'image/gif' }],
    ['a web page', 10, { type: 'text/html' }],
  ])('is refused when it is %s', async (_name, size, headers) => {
    expect(await send(size, headers)).toBe('Send a JPEG, PNG or WebP picture');
  });

  it('is refused when it is packed, because it could be huge inside', async () => {
    expect(await send(10, { 'content-encoding': 'gzip' })).toBe(415);
  });
});
