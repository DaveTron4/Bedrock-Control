import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Resolve workspace packages (@craftctl/*) to their TypeScript source so tests
// never depend on a prior build.
const packagesDir = fileURLToPath(new URL('./packages', import.meta.url));
const appsDir = fileURLToPath(new URL('./apps', import.meta.url));
const alias = [
  // Subpath exports, e.g. @craftctl/db/testing → packages/db/src/testing.ts
  { find: /^@craftctl\/([^/]+)\/(.+)$/, replacement: `${packagesDir}/$1/src/$2.ts` },
  ...readdirSync(packagesDir)
    .filter((name) => existsSync(`${packagesDir}/${name}/src/index.ts`))
    .map((name) => ({
      find: new RegExp(`^@craftctl/${name}$`),
      replacement: `${packagesDir}/${name}/src/index.ts`,
    })),
  // Apps, for cross-app integration tests (e.g. the control plane driving a real agent)
  ...readdirSync(appsDir)
    .filter((name) => existsSync(`${appsDir}/${name}/src/index.ts`))
    .map((name) => ({
      find: new RegExp(`^@craftctl/${name}$`),
      replacement: `${appsDir}/${name}/src/index.ts`,
    })),
];

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['{apps,packages}/*/src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['{apps,packages}/*/src/**/*.ts'],
      // Entry points and type-only modules are exercised by integration/e2e tests
      exclude: [
        '**/*.test.ts',
        '**/src/index.ts',
        '**/src/main.ts',
        '**/types.ts',
        // Thin I/O adapters over Docker or Discord; they need the real service
        '**/*.adapter.ts',
      ],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
      reporter: ['text', 'json-summary', 'lcov'],
    },
  },
});
