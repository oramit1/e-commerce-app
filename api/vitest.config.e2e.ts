import { defineConfig } from 'vitest/config';

// e2e tests run only against shop_test (created by docker/postgres/init), never the dev database.
process.env.DB_NAME = 'shop_test';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    env: { DB_NAME: 'shop_test' },
    fileParallelism: false,
  },
});
