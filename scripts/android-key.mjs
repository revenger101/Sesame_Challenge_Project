/**
 * Creates the key that signs the Android app, once for the whole life of the app.
 * Phones only accept an update signed with the same key, so keep the file and its
 * password in a safe place. Neither must ever be committed: the repository is public.
 *
 *   npm run android:key [-- <file>]      default: ../challenge-release.jks, outside the repository
 *
 * keytool asks for the password itself: it is never shown, nor kept by this script.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(process.argv[2] ?? join(ROOT, '..', 'challenge-release.jks'));
const ALIAS = 'challenge'; // also in android/app/build.gradle

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!relative(ROOT, file).startsWith('..') && relative(ROOT, file) !== file)
  fail('Choisissez un emplacement en dehors du dépôt : cette clé ne doit jamais être publiée.');
if (existsSync(file)) fail(`${file} existe déjà. Cette clé est définitive : elle n’est pas remplacée.`);

const exe = process.platform === 'win32' ? 'keytool.exe' : 'keytool';
const keytool =
  [
    process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin', exe),
    'C:/Program Files/Android/Android Studio/jbr/bin/keytool.exe',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool',
  ].find((path) => path && existsSync(path)) ?? exe;

const run = (args) => spawnSync(keytool, args, { stdio: 'inherit' }).status === 0;

console.log(
  'Choisissez un mot de passe (12 caractères ou plus) et gardez-en une copie. Rien ne s’affiche pendant la saisie.\n',
);
const created = run([
  '-genkeypair',
  ...['-keystore', file, '-storetype', 'PKCS12', '-alias', ALIAS],
  ...['-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000'],
  ...['-dname', 'CN=Challenge Entreprendre, O=Universite SESAME, C=TN'],
]);
if (!created || !existsSync(file)) fail('La clé n’a pas été créée.');

const encoded = `${file}.base64.txt`;
writeFileSync(encoded, readFileSync(file).toString('base64'));

console.log('\nEmpreintes de la clé, à donner à Firebase (SHA1 et SHA256). Même mot de passe :\n');
run(['-list', '-v', '-keystore', file, '-alias', ALIAS]);

console.log(`
✓ Clé créée : ${file}

À faire maintenant :
  1. Gardez ce fichier et son mot de passe en lieu sûr (pas dans le dépôt, pas par e-mail).
  2. GitHub → Settings → Environments → production → Environment secrets :
       ANDROID_KEYSTORE_BASE64    le contenu de ${encoded}
       ANDROID_KEYSTORE_PASSWORD  le mot de passe
     puis supprimez ${encoded}.
  3. Firebase (projet de production) → Paramètres du projet → application Android →
     Ajouter une empreinte : SHA1, puis SHA256.
`);
