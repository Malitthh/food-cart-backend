import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      include: ['src/**/*.js'],
      // tests/api/start.test.js starts the programs for real, where coverage cannot see them.
      // `npm run test:mongo` covers the MongoDB store.
      exclude: ['src/demo.js', 'src/server.js', 'src/listen.js', 'src/store/mongo.js'],
      reporter: ['text', 'html'],
      thresholds: { lines: 95, functions: 95, branches: 90 },
    },
  },
});
