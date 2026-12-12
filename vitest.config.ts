import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Resolve workspace packages (@craftctl/*) to their TypeScript source so tests
// never depend on a prior build.
const packagesDir = fileURLToPath(new URL('./packages', import.meta.url));
const alias = Object.fromEntries(
  readdirSync(packagesDir)
    .filter((name) => existsSync(`${packagesDir}/${name}/src/index.ts`))
    .map((name) => [`@craftctl/${name}`, `${packagesDir}/${name}/src/index.ts`]),
);

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['{apps,packages}/*/src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['{apps,packages}/*/src/**/*.ts'],
      // Entry points and type-only modules are exercised by integration/e2e tests
      exclude: ['**/*.test.ts', '**/src/index.ts', '**/src/main.ts', '**/types.ts'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
      reporter: ['text', 'json-summary', 'lcov'],
    },
  },
});
