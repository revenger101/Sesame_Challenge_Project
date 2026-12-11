/**
 * Manages backoffice administrators from a terminal. The security rules only let an
 * admin add another admin, so the very first one is created here (later ones from
 * the app: Administration → Administrateurs).
 *
 *   npm run admin -- list
 *   npm run admin -- add prenom.nom@sesame.com.tn
 *   npm run admin -- remove prenom.nom@sesame.com.tn
 *
 * Targets the project of the service account in GOOGLE_APPLICATION_CREDENTIALS
 * (or FIREBASE_SERVICE_ACCOUNT = its JSON), or the emulator when
 * FIRESTORE_EMULATOR_HOST is set (with GCLOUD_PROJECT=demo-challenge).
 */
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const [command, rawEmail] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase() ?? '';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const serviceAccount = process.env['FIREBASE_SERVICE_ACCOUNT']?.trim();
initializeApp(
  serviceAccount
    ? { credential: cert(JSON.parse(serviceAccount)) }
    : process.env['FIRESTORE_EMULATOR_HOST']
      ? { projectId: process.env['GCLOUD_PROJECT'] ?? 'demo-challenge' }
      : { credential: applicationDefault() },
);
const db = getFirestore();

async function main(): Promise<void> {
  const target = process.env['FIRESTORE_EMULATOR_HOST']
    ? `émulateur ${process.env['FIRESTORE_EMULATOR_HOST']}`
    : 'projet Firebase';
  switch (command) {
    case 'list': {
      const snap = await db.collection('admins').orderBy('email').get();
      console.log(snap.empty ? 'Aucun administrateur.' : snap.docs.map((d) => `  ${d.id}`).join('\n'));
      return;
    }
    case 'add': {
      if (!EMAIL.test(email)) throw new Error(`Adresse invalide : « ${rawEmail ?? ''} »`);
      await db.doc(`admins/${email}`).set({ email, addedByEmail: 'cli', addedAt: FieldValue.serverTimestamp() });
      console.log(
        `✓ ${email} a les droits d'administration (${target}). Connexion avec cette adresse, une fois vérifiée.`,
      );
      return;
    }
    case 'remove': {
      const ref = db.doc(`admins/${email}`);
      if (!(await ref.get()).exists) throw new Error(`${email} n'a pas les droits d'administration.`);
      await ref.delete();
      console.log(`✓ ${email} n'a plus les droits d'administration (${target}).`);
      return;
    }
    default:
      console.log('Usage : npm run admin -- list | add <email> | remove <email>');
      process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
