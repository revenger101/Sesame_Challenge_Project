import { defineConfig } from 'vitest/config';

// Pure domain logic (grades, composition, auto-assignment, overlaps, KPIs, import)
// and the layout of the PDF exports: runs in plain Node without the Angular builder, so it is fast in CI.
export default defineConfig({
  test: {
    include: ['src/app/domain/**/*.spec.ts', 'tests/export/**/*.spec.ts', 'tests/scripts/**/*.spec.ts'],
    environment: 'node',
    globals: true,
  },
});
