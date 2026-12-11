import { defineConfig } from 'vitest/config';

// Security rules tests: they need the Firestore emulator, so run them with
// `npm run test:rules` (wraps vitest in `firebase emulators:exec`).
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    globals: true,
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
