/**
 * Fills a live site with invented data, so people can try the beta.
 *
 *   npm run seed:beta                → mid-challenge: past workshops, attendance, evaluations
 *   npm run seed:beta registration   → registration open, the challenge starts in a week
 *   npm run seed:beta remove         → deletes all of it and reactivates the previous edition
 *
 * Usually run from GitHub: Actions → Demo data → Run workflow (.github/workflows/demo-data.yml).
 * From a terminal it needs GOOGLE_APPLICATION_CREDENTIALS = path to a service account key
 * of the dev project (or FIREBASE_SERVICE_ACCOUNT = its JSON).
 *
 * SEED_TARGET=prod, set by the workflow after its approval step, is the only way to reach
 * production; it is refused there as soon as a real student has signed up, because the
 * demo would take the place of their edition.
 *
 * Everything lives in its own edition (`demo-beta`) with invented @demo.test addresses:
 * `.test` is a reserved domain, so no real person can ever receive an e-mail. Other
 * editions and accounts are never touched. Running it again starts the demo afresh,
 * with dates around today. The repository is public, so the password is never in it:
 * it is read from BETA_PASSWORD, or drawn at random and printed. GitHub logs are public too:
 * there BETA_PASSWORD is required and never printed.
 */
import { cert, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { writeSampleEdition } from './lib/sample-edition';

const PROJECTS: Record<string, string> = { dev: 'sesame-challenge-dev', prod: 'sesame-challenge-prod' };
const TARGET = process.env['SEED_TARGET']?.trim() || 'dev';
const ON_GITHUB = process.env['GITHUB_ACTIONS'] === 'true';
/** Published in the README for the local emulators: never on a live site. */
const LOCAL_PASSWORD = 'Challenge2027!';
const EID = 'demo-beta';
const DOMAIN = 'demo.test';
const MODES = ['challenge', 'registration', 'remove'] as const;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const mode = (process.argv[2] ?? 'challenge') as (typeof MODES)[number];
if (!MODES.includes(mode)) fail(`Option inconnue : « ${mode} ». Options : registration, remove.`);

/** The target's project, or a `demo-` project when both emulators are configured (tests). */
function connect(): string {
  const emulators = [process.env['FIRESTORE_EMULATOR_HOST'], process.env['FIREBASE_AUTH_EMULATOR_HOST']];
  if (emulators.some(Boolean)) {
    const projectId = process.env['GCLOUD_PROJECT'] ?? '';
    if (!emulators.every(Boolean) || !projectId.startsWith('demo-'))
      fail('Refus : émulateurs incomplets ou projet qui ne commence pas par « demo- ».');
    initializeApp({ projectId });
    return projectId;
  }
  const expected = PROJECTS[TARGET];
  if (!expected) fail(`SEED_TARGET inconnu : « ${TARGET} ».`);
  const path = process.env['GOOGLE_APPLICATION_CREDENTIALS'];
  let key: { project_id?: string };
  try {
    const json = process.env['FIREBASE_SERVICE_ACCOUNT']?.trim() || (path ? readFileSync(path, 'utf8') : '');
    if (!json) fail('GOOGLE_APPLICATION_CREDENTIALS doit indiquer la clé du compte de service du projet dev.');
    key = JSON.parse(json) as { project_id?: string };
  } catch {
    fail('Clé du compte de service illisible.');
  }
  if (key.project_id !== expected)
    fail(`Refus : cette clé est celle de « ${key.project_id} », pas de « ${expected} ».`);
  if (process.env['BETA_PASSWORD']?.trim() === LOCAL_PASSWORD)
    fail('BETA_PASSWORD : ce mot de passe est public (README). Choisissez-en un autre.');
  initializeApp({ credential: cert(key as ServiceAccount), projectId: expected });
  return expected;
}

function choosePassword(): string {
  const chosen = process.env['BETA_PASSWORD']?.trim();
  if (chosen) {
    if (chosen.length < 10) fail('BETA_PASSWORD : au moins 10 caractères.');
    return chosen;
  }
  if (ON_GITHUB && mode !== 'remove') fail('Ajoutez d’abord le secret BETA_PASSWORD à cet environnement GitHub.');
  // No look-alike characters (0/O, 1/l/I): testers type it on a phone.
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return `Beta-${Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join('')}`;
}

const password = choosePassword();
const project = connect();
const db = getFirestore();
const auth = getAuth();
const config = db.doc('config/app');
/** Remembers which edition was active before the demo. */
const memo = db.doc('config/beta');

async function removeDemo(): Promise<number> {
  const uids: string[] = [];
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) if (u.email?.endsWith(`@${DOMAIN}`)) uids.push(u.uid);
    pageToken = page.pageToken;
  } while (pageToken);

  for (const uid of uids) await db.recursiveDelete(db.doc(`users/${uid}`));
  if (uids.length > 0) {
    const result = await auth.deleteUsers(uids);
    if (result.failureCount > 0) throw new Error(`${result.failureCount} compte(s) non supprimé(s).`);
  }
  const queued = await db.collection('notificationQueue').where('editionId', '==', EID).get();
  for (const doc of queued.docs) await doc.ref.delete();
  await db.recursiveDelete(db.doc(`editions/${EID}`));
  return uids.length;
}

/** In production the demo must never hide an edition that real students already use. */
async function refuseIfInUse(editionId: string | null): Promise<void> {
  if (TARGET !== 'prod' || !editionId || editionId === EID) return;
  const students = await db
    .collection(`editions/${editionId}/roster`)
    .where('roles', 'array-contains', 'student')
    .get();
  const signedUp = students.docs.filter((d) => d.get('uid')).length;
  if (signedUp > 0)
    fail(`Refus : ${signedUp} étudiant(s) utilisent déjà l'édition active. La démo prendrait sa place.`);
}

async function main(): Promise<void> {
  const active = ((await config.get()).get('activeEditionId') as string | undefined) ?? null;

  if (mode === 'remove') {
    const previous = ((await memo.get()).get('previousEditionId') as string | undefined) ?? null;
    if (active === EID)
      await config.set({ activeEditionId: previous, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const count = await removeDemo();
    await memo.delete();
    console.log(
      `✓ Démo supprimée de ${project} (${count} comptes). Édition active : ${previous ?? active ?? 'aucune'}`,
    );
    return;
  }

  await refuseIfInUse(active);
  if (active !== EID) await memo.set({ previousEditionId: active });
  await removeDemo();
  const { text, accounts } = await writeSampleEdition({
    db,
    auth,
    eid: EID,
    name: "Challenge d'Entreprendre (démo)",
    domain: DOMAIN,
    allowedEmailDomains: [DOMAIN, 'sesame.com.tn'],
    password,
    registration: mode === 'registration',
  });
  await config.set({ activeEditionId: EID, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

  console.log(
    `\n✓ ${project} — ${text}\n\nComptes de démonstration (mot de passe : ${ON_GITHUB ? 'secret BETA_PASSWORD' : password}) :`,
  );
  for (const [label, email] of accounts) console.log(`  ${label.padEnd(24)} ${email}`);
  console.log('\nBackoffice : votre propre compte administrateur. Pour tout effacer : option « remove ».\n');
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
