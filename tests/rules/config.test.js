import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

describe('R4 settings', () => {
  it('works with the empty values of .env.example', () => {
    const config = loadConfig({ PORT: '', DATABASE_URL: '', TRUST_PROXY: '' });
    expect(config).toMatchObject({ port: 5000, webOrigins: ['http://localhost:3000'], trustProxy: 0 });
  });

  it('asks for https cookies only in production', () => {
    expect([loadConfig({}).production, loadConfig({ NODE_ENV: 'production' }).production]).toEqual([
      false,
      true,
    ]);
  });

  it('names a wrong setting without its value', () => {
    const start = () => loadConfig({ DATABASE_URL: 'postgres://user:hidden@host' });
    expect(start).toThrow('DATABASE_URL must start with mongodb://');
    expect(start).not.toThrow('hidden');
  });
});
