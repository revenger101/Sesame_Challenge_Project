/**
 * Backs up and restores the Firestore data (.github/workflows/backup.yml).
 *
 *   npm run backup -- save <file>               encrypted copy of the whole database
 *   npm run backup -- check <file>              opens the file and lists what it holds
 *   npm run backup -- restore <file>            puts the saved documents back
 *   npm run backup -- restore <file> --exact    same, and deletes the documents created since
 *
 * Sign-in accounts (Firebase Auth) are not included: passwords cannot be copied.
 * Nothing is lost with them, since people are known by their e-mail address. On
 * a new project, everyone creates an account again and finds their data.
 *
 * Environment:
 *   FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS, or the emulator
 *   BACKUP_PASSWORD   encrypts the file; without it the backup cannot be opened
 *   RESTORE_TARGET    project id to write to: must be the one of the key (restore only)
 */
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import {
  FieldPath,
  getFirestore,
  type CollectionReference,
  type DocumentReference,
  type QuerySnapshot,
} from 'firebase-admin/firestore';
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { decode, encode, open, seal, type Backup } from './lib/backup-file';

/** Rebuilt by themselves, or of no use later. */
const SKIPPED = new Set(['reminderLog', 'errorReports']);
/** Collections whose documents are known to have none below them: asking costs one read per document. */
const LEAVES = new Set([
  'config',
  'admins',
  'notificationQueue',
  'roster',
  'invitations',
  'workshops',
  'slots',
  'bookings',
  'attendance',
  'results',
  'audit',
  'advice',
  'private',
  'devices',
]);
const PAGE = 500;
const PARALLEL = 25;

const env = (name: string): string => process.env[name]?.trim() ?? '';
const [command, file, ...flags] = process.argv.slice(2);

const emulator = !!env('FIRESTORE_EMULATOR_HOST');
const serviceAccount = env('FIREBASE_SERVICE_ACCOUNT');
// Local data is invented: the smoke test of the scripts needs no settings.
const PASSWORD = env('BACKUP_PASSWORD') || (emulator ? 'emulateur local seulement' : '');

function keyFileProject(): string {
  const path = env('GOOGLE_APPLICATION_CREDENTIALS');
  return path ? (JSON.parse(readFileSync(path, 'utf8')) as { project_id: string }).project_id : '';
}

const projectId = emulator
  ? env('GCLOUD_PROJECT') || 'demo-challenge'
  : serviceAccount
    ? (JSON.parse(serviceAccount) as { project_id: string }).project_id
    : keyFileProject();

function connect() {
  if (emulator) initializeApp({ projectId });
  else
    initializeApp({ projectId, credential: serviceAccount ? cert(JSON.parse(serviceAccount)) : applicationDefault() });
  return getFirestore();
}

// ── Reading ────────────────────────────────────────────────────────────────

async function readCollection(col: CollectionReference, docs: Backup['docs']): Promise<void> {
  const refs: DocumentReference[] = [];
  for (let last: string | null = null; ;) {
    const base = col.orderBy(FieldPath.documentId()).limit(PAGE);
    const snap: QuerySnapshot = await (last === null ? base : base.startAfter(last)).get();
    for (const d of snap.docs) {
      docs[d.ref.path] = encode(d.data(), d.ref.path);
      refs.push(d.ref);
    }
    if (snap.size < PAGE) break;
    last = snap.docs[snap.size - 1].id;
  }
  // "Leaf" collections are still sampled: a sub-collection added one day must not be missed.
  const parents = LEAVES.has(col.id) ? refs.slice(0, 3) : refs;
  for (let i = 0; i < parents.length; i += PARALLEL) {
    const found = await Promise.all(parents.slice(i, i + PARALLEL).map((ref) => ref.listCollections()));
    for (const sub of found.flat()) {
      if (LEAVES.has(col.id))
        throw new Error(`Sous-collection inattendue : ${sub.path}. Retirez « ${col.id} » de LEAVES.`);
      await readCollection(sub, docs);
    }
  }
}

async function readAll(): Promise<Backup> {
  const docs: Backup['docs'] = {};
  for (const col of await db.listCollections()) if (!SKIPPED.has(col.id)) await readCollection(col, docs);
  return { projectId, createdAt: new Date().toISOString(), docs };
}

/** "editions/e2027/teams/abc" → "editions/teams" */
const kind = (path: string) =>
  path
    .split('/')
    .filter((_, i) => i % 2 === 0)
    .join('/');

/** Counts only: the logs of the workflows are public. */
function summary(b: Backup): string {
  const counts = new Map<string, number>();
  for (const path of Object.keys(b.docs)) counts.set(kind(path), (counts.get(kind(path)) ?? 0) + 1);
  return [...counts]
    .sort(([a], [z]) => a.localeCompare(z))
    .map(([k, n]) => `  ${k.padEnd(34)} ${n}`)
    .join('\n');
}

// ── Commands ───────────────────────────────────────────────────────────────

async function save(): Promise<void> {
  const backup = await readAll();
  const total = Object.keys(backup.docs).length;
  // An empty backup would look like a success and replace good ones.
  if (total === 0) throw new Error('La base est vide : aucune sauvegarde créée.');
  const sealed = seal(backup, PASSWORD);
  writeFileSync(file, sealed);
  // Reads the file back: a backup that cannot be opened is worse than none.
  if (!isDeepStrictEqual(open(readFileSync(file), PASSWORD), JSON.parse(JSON.stringify(backup))))
    throw new Error('La sauvegarde relue est différente des données.');
  console.log(`${summary(backup)}\n✓ ${projectId} : ${total} documents, ${Math.ceil(sealed.length / 1024)} Ko, relus.`);
}

function check(): void {
  const b = open(readFileSync(file), PASSWORD);
  console.log(`Sauvegarde de ${b.projectId}, ${b.createdAt}\n${summary(b)}`);
}

async function restore(): Promise<void> {
  if (!emulator && env('RESTORE_TARGET') !== projectId)
    throw new Error(`RESTORE_TARGET doit valoir « ${projectId} », le projet de la clé utilisée.`);
  const backup = open(readFileSync(file), PASSWORD);
  const current = await readAll();

  const changed = Object.entries(backup.docs).filter(
    ([path, fields]) => !isDeepStrictEqual(JSON.parse(JSON.stringify(current.docs[path] ?? null)), fields),
  );
  const extra = Object.keys(current.docs).filter((path) => !(path in backup.docs));
  const exact = flags.includes('--exact');

  const writer = db.bulkWriter();
  for (const [path, fields] of changed) void writer.set(db.doc(path), decode(fields) as Record<string, unknown>);
  if (exact) for (const path of extra) void writer.delete(db.doc(path));
  await writer.close();

  console.log(`Sauvegarde du ${backup.createdAt} (${backup.projectId}) → ${projectId}`);
  console.log(
    `✓ ${changed.length} document(s) remis en place, ${Object.keys(backup.docs).length - changed.length} déjà identique(s).`,
  );
  console.log(
    exact
      ? `✓ ${extra.length} document(s) créé(s) depuis, supprimé(s).`
      : `${extra.length} document(s) créé(s) depuis, conservé(s).`,
  );
}

const db = connect();
const actions: Record<string, () => Promise<void> | void> = { save, check, restore };
const action = actions[command];
if (!action || !file) {
  console.error('Usage : npm run backup -- save|check|restore <fichier> [--exact]');
  process.exit(1);
}
Promise.resolve()
  .then(action)
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
