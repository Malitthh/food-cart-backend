import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

describe('R4 settings', () => {
  it('refuses production without a secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('JWT_SECRET is required in production');
  });

  it('refuses a secret of 31 characters and never repeats it', () => {
    const short = 'k'.repeat(31);
    const start = () => loadConfig({ NODE_ENV: 'production', JWT_SECRET: short });
    expect(start).toThrow('JWT_SECRET must have at least 32 characters');
    expect(start).not.toThrow(short);
  });

  it('accepts a secret of 32 characters', () => {
    const config = loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'k'.repeat(32) });
    expect(config.production).toBe(true);
  });

  it('makes a new secret for each start in development', () => {
    expect(loadConfig({}).jwtSecret).not.toBe(loadConfig({}).jwtSecret);
  });

  it('works with the empty values of .env.example', () => {
    const config = loadConfig({ PORT: '', DATABASE_URL: '', JWT_SECRET: '', TRUST_PROXY: '' });
    expect(config).toMatchObject({ port: 5000, webOrigins: ['http://localhost:3000'], trustProxy: 0 });
  });

  it('names a wrong setting without its value', () => {
    const start = () => loadConfig({ DATABASE_URL: 'postgres://user:hidden@host' });
    expect(start).toThrow('DATABASE_URL must start with mongodb://');
    expect(start).not.toThrow('hidden');
  });
});
