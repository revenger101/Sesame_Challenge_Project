/**
 * Runs a TypeScript script that imports the app's domain code.
 *
 *   node scripts/run-ts.mjs scripts/seed-emulator.ts [args…]
 *
 * The script is bundled with esbuild (npm packages stay external) into
 * node_modules/.cache/run-ts, so bare imports resolve against the project's
 * node_modules, then imported. No type checking here: `npm run typecheck` does it.
 */
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [entry, ...args] = process.argv.slice(2);
if (!entry) {
  console.error('Usage: node scripts/run-ts.mjs <script.ts> [args…]');
  process.exit(1);
}

const outDir = resolve('node_modules/.cache/run-ts');
mkdirSync(outDir, { recursive: true });
const outfile = resolve(outDir, `${basename(entry, '.ts')}.mjs`);

await build({
  entryPoints: [resolve(entry)],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: 'inline',
  logLevel: 'warning',
});

process.argv = [process.argv[0], outfile, ...args];
await import(pathToFileURL(outfile).href);
