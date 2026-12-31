import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      include: ['src/**/*.js'],
      // These need a port or a real MongoDB, which no unit test has. See "What the tests do not prove".
      exclude: ['src/demo.js', 'src/server.js', 'src/listen.js', 'src/store/mongo.js'],
      reporter: ['text', 'html'],
      thresholds: { lines: 95, functions: 95, branches: 90 },
    },
  },
});
