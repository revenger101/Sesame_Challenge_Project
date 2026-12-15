import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** Fresh sample edition before the run: the emulators are wiped and seeded again. */
export default function globalSetup(): void {
  if (!process.env['FIRESTORE_EMULATOR_HOST']) {
    throw new Error('Firebase emulators not found: run the tests with "npm run e2e".');
  }
  const root = path.resolve(__dirname, '..');
  execFileSync(process.execPath, ['scripts/run-ts.mjs', 'scripts/seed-emulator.ts'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, GCLOUD_PROJECT: 'demo-challenge' },
  });
}
