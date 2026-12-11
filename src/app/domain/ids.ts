/**
 * Deterministic document ids. The security rules rebuild some of these paths
 * (invitations, evaluation audit entries), so the formats here and in
 * `firestore.rules` must stay identical.
 */

export function invitationId(teamId: string, email: string): string {
  return `${teamId}__${email}`;
}

export function attendanceId(activityType: 'workshop' | 'booking', activityId: string): string {
  return `${activityType}_${activityId}`;
}

export function evaluationAuditId(evaluationId: string, revision: number): string {
  return `${evaluationId}_r${revision}`;
}

/** Random, URL-safe id for client-created documents that need a known id before writing. */
export function newId(length = 20): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let id = '';
  for (const b of bytes) id += alphabet[b % alphabet.length];
  return id;
}

/** Small deterministic PRNG (mulberry32) so that auto-assignment previews are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Positive 31-bit hash, used for local notification ids. */
export function hashToInt(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 1 || 1;
}
