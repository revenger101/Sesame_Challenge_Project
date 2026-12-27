/**
 * The Google credential of the scripts that reach a real Firebase project, in order:
 *   FIREBASE_SERVICE_ACCOUNT        the JSON of a service account key (GitHub secret, being phased out)
 *   GOOGLE_APPLICATION_CREDENTIALS  a file: a key on a computer, or in GitHub Actions the short-lived
 *                                   keyless sign-in written by google-github-actions/auth
 *                                   (docs/security/keyless-github.md)
 */
import { applicationDefault, cert, type Credential } from 'firebase-admin/app';
import { readFileSync } from 'node:fs';

interface CredentialFile {
  type?: string;
  project_id?: string;
  /** Keyless sign-in: …/serviceAccounts/<name>@<project>.iam.gserviceaccount.com:generateAccessToken */
  service_account_impersonation_url?: string;
}

const env = (name: string): string => process.env[name]?.trim() ?? '';

function credentialFile(): CredentialFile | null {
  const path = env('GOOGLE_APPLICATION_CREDENTIALS');
  const json = env('FIREBASE_SERVICE_ACCOUNT') || (path ? readFileSync(path, 'utf8') : '');
  return json ? (JSON.parse(json) as CredentialFile) : null;
}

export function googleCredential(): Credential {
  const json = env('FIREBASE_SERVICE_ACCOUNT');
  return json ? cert(JSON.parse(json)) : applicationDefault();
}

/**
 * The project of the service account the credential acts as, '' when there is none. Taken from the
 * credential itself, never from a variable, so that a dev key cannot be pointed at prod by mistake.
 */
export function credentialProject(): string {
  const c = credentialFile();
  if (!c) return '';
  if (c.project_id) return c.project_id;
  const m = /serviceAccounts\/[^@/]+@([a-z0-9-]+)\.iam\.gserviceaccount\.com/.exec(
    c.service_account_impersonation_url ?? '',
  );
  return m?.[1] ?? '';
}
