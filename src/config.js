import { z } from 'zod';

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
  if (problems.length > 0) throw new Error(`Wrong settings: ${problems.join('; ')}. See .env.example.`);

  const values = result.data;
  return Object.freeze({
    production: values.NODE_ENV === 'production',
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    webOrigins: values.WEB_ORIGINS.split(',').map((origin) => origin.trim()),
    trustProxy: values.TRUST_PROXY,
    signupsPerHour: 20,
    photosPerHour: 60,
    requestsPerMinute: 600,
  });
}
