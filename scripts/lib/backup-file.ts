import { Timestamp } from 'firebase-admin/firestore';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * Format of the backup files: JSON, compressed, then encrypted with a password
 * (AES-256-GCM, key derived with scrypt). The repository is public and so are
 * the files its workflows keep: an unencrypted backup would publish the grades.
 *
 *   "SESAMEBK" + version (1 byte) + salt (16) + iv (12) + tag (16) + data
 */

export interface Backup {
  projectId: string;
  /** ISO date. */
  createdAt: string;
  /** Document path → encoded fields. */
  docs: Record<string, unknown>;
}

export const MIN_PASSWORD = 12;

const MAGIC = Buffer.from('SESAMEBK');
const VERSION = 1;
const HEADER = MAGIC.length + 1;
const SALT = 16;
const IV = 12;
const TAG = 16;

const key = (password: string, salt: Buffer) =>
  scryptSync(password.normalize('NFC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 });

export function seal(backup: Backup, password: string): Buffer {
  if (password.length < MIN_PASSWORD)
    throw new Error(`BACKUP_PASSWORD doit contenir au moins ${MIN_PASSWORD} caractères.`);
  const head = Buffer.concat([MAGIC, Buffer.from([VERSION])]);
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', key(password, salt), iv);
  cipher.setAAD(head);
  const data = Buffer.concat([cipher.update(gzipSync(JSON.stringify(backup))), cipher.final()]);
  return Buffer.concat([head, salt, iv, cipher.getAuthTag(), data]);
}

export function open(file: Buffer, password: string): Backup {
  if (file.length < HEADER + SALT + IV + TAG || !file.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error('Ce fichier n’est pas une sauvegarde du Challenge.');
  if (file[MAGIC.length] !== VERSION) throw new Error(`Version de sauvegarde inconnue : ${file[MAGIC.length]}.`);
  let at = HEADER;
  const take = (n: number) => file.subarray(at, (at += n));
  const salt = take(SALT);
  const iv = take(IV);
  const tag = take(TAG);
  const decipher = createDecipheriv('aes-256-gcm', key(password, salt), iv);
  decipher.setAAD(file.subarray(0, HEADER));
  decipher.setAuthTag(tag);
  let data: Buffer;
  try {
    data = Buffer.concat([decipher.update(file.subarray(at)), decipher.final()]);
  } catch {
    throw new Error('Mot de passe incorrect, ou fichier endommagé.');
  }
  return JSON.parse(gunzipSync(data).toString('utf8')) as Backup;
}

/** Firestore value → JSON. Refuses what it does not know rather than losing it silently. */
export function encode(value: unknown, where = ''): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : { $number: String(value) };
  // Firestore keeps microseconds: seconds and nanoseconds, not a Date.
  if (value instanceof Timestamp) return { $time: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map((v, i) => encode(v, `${where}[${i}]`));
  if (typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)))
    return {
      // Wrapped, so that a field called "$time" is never taken for a date.
      $map: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v, `${where}.${k}`)])),
    };
  throw new Error(`Type de donnée non pris en charge : ${where}`);
}

export function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const v = value as { $time?: [number, number]; $number?: string; $map?: Record<string, unknown> };
    if (v.$time) return new Timestamp(v.$time[0], v.$time[1]);
    if (v.$number) return Number(v.$number);
    return Object.fromEntries(Object.entries(v.$map ?? {}).map(([k, x]) => [k, decode(x)]));
  }
  return value;
}
