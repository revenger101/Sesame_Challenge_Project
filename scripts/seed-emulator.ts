/**
 * Fills the local Firebase emulators with a realistic edition.
 *
 *   npm run emulators            (other terminal)
 *   npm run seed                 → mid-challenge: past workshops, attendance, validated evaluations
 *   npm run seed -- --registration → registration open, the challenge starts in a week
 *
 * The data itself is in lib/sample-edition.ts. Every account uses the password below.
 * Refuses to run against anything but a `demo-` project on the emulators.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

import { writeSampleEdition } from './lib/sample-edition';

const PROJECT = process.env['GCLOUD_PROJECT'] ?? 'demo-challenge';
const FIRESTORE_HOST = (process.env['FIRESTORE_EMULATOR_HOST'] ??= '127.0.0.1:8080');
const AUTH_HOST = (process.env['FIREBASE_AUTH_EMULATOR_HOST'] ??= '127.0.0.1:9099');
const PASSWORD = 'Challenge2027!';
const EID = 'e2027';
const DOMAIN = 'sesame.com.tn';
const ADMIN = { email: `admin@${DOMAIN}`, firstName: 'Admin', lastName: 'Challenge' };
const REGISTRATION = process.argv.includes('--registration');

if (!PROJECT.startsWith('demo-')) {
  console.error(`Refus : le projet « ${PROJECT} » n'est pas un projet de démonstration (demo-…).`);
  process.exit(1);
}

initializeApp({ projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();

async function resetEmulators(): Promise<void> {
  try {
    await fetch(`http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
      method: 'DELETE',
    });
    await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  } catch {
    console.error(`Émulateurs injoignables (${FIRESTORE_HOST}, ${AUTH_HOST}). Lancez d'abord : npm run emulators`);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  await resetEmulators();
  const { text, accounts } = await writeSampleEdition({
    db,
    auth,
    eid: EID,
    name: "Challenge d'Entreprendre 2027",
    domain: DOMAIN,
    allowedEmailDomains: [DOMAIN],
    password: PASSWORD,
    registration: REGISTRATION,
    admin: ADMIN,
  });
  await db.doc('config/app').set({ activeEditionId: EID, updatedAt: FieldValue.serverTimestamp() });

  console.log(`\n✓ ${text}\n\nComptes (mot de passe : ${PASSWORD}) :`);
  for (const [label, email] of [['Administrateur', ADMIN.email], ...accounts])
    console.log(`  ${label.padEnd(24)} ${email}`);
  console.log('\nUI des émulateurs : http://127.0.0.1:4000 · application : npm start\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
