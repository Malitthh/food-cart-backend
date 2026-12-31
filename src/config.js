import { randomBytes } from 'node:crypto';
import { z } from 'zod';

export const MIN_SECRET_LENGTH = 32;

const blankIsMissing = (value) => (value === '' ? undefined : value);
const optional = (schema) => z.preprocess(blankIsMissing, schema.optional());

const envSchema = z.object({
  NODE_ENV: z.preprocess(
    blankIsMissing,
    z.enum(['development', 'test', 'production']).default('development'),
  ),
  PORT: z.preprocess(blankIsMissing, z.coerce.number().int().min(0).max(65_535).default(5000)),
  DATABASE_URL: optional(
    z.string().regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),
  ),
  JWT_SECRET: optional(
    z.string().min(MIN_SECRET_LENGTH, `must have at least ${MIN_SECRET_LENGTH} characters`),
  ),
  WEB_ORIGINS: z.preprocess(blankIsMissing, z.string().default('http://localhost:3000')),
  TRUST_PROXY: z.preprocess(blankIsMissing, z.coerce.number().int().min(0).max(5).default(0)),
});

/**
 * Reads the settings once, at the start. A wrong setting stops the program here,
 * with the name of the setting but never its value.
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env) {
  const result = envSchema.safeParse(env);
  const problems = result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path[0]} ${issue.message}`);
  if (env.NODE_ENV === 'production' && !env.JWT_SECRET) problems.push('JWT_SECRET is required in production');
  if (problems.length > 0) throw new Error(`Wrong settings: ${problems.join('; ')}. See .env.example.`);

  const values = result.data;
  return Object.freeze({
    production: values.NODE_ENV === 'production',
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    // Without a secret, development gets a new one at every start: safe, and logins end on a restart.
    jwtSecret: values.JWT_SECRET ?? randomBytes(48).toString('base64url'),
    webOrigins: values.WEB_ORIGINS.split(',').map((origin) => origin.trim()),
    trustProxy: values.TRUST_PROXY,
    signupsPerHour: 20,
  });
}
