import { Timestamp } from 'firebase-admin/firestore';

import { decode, encode, open, seal, type Backup } from '../../scripts/lib/backup-file';

const PASSWORD = 'phrase de test assez longue';
const data = {
  name: 'Équipe à « Tunis »',
  empty: null,
  count: 3,
  ratio: 0.1,
  ok: false,
  at: new Timestamp(1_800_000_000, 123_456_000),
  list: [1, { at: new Timestamp(5, 0) }, []],
  map: { $time: [1, 2], 'a.b@c.tn': { program: 'ING4' } },
};
const backup: Backup = {
  projectId: 'demo',
  createdAt: '2027-04-05T02:00:00.000Z',
  docs: { 'editions/e1': encode(data) },
};

describe('backup file', () => {
  it('gives back exactly what went in', () => {
    const back = open(seal(backup, PASSWORD), PASSWORD);
    expect(back).toEqual(backup);
    const doc = decode(back.docs['editions/e1']) as typeof data;
    expect(doc).toEqual(data);
    expect(doc.at).toBeInstanceOf(Timestamp);
    expect(doc.at.nanoseconds).toBe(123_456_000);
    expect(decode(encode(Number.NaN))).toBeNaN();
  });

  it('is unreadable without the password', () => {
    const file = seal(backup, PASSWORD);
    expect(file.includes('Tunis')).toBe(false);
    expect(() => open(file, 'une autre phrase longue')).toThrow('Mot de passe incorrect');
  });

  it('detects a damaged file', () => {
    const file = seal(backup, PASSWORD);
    file[file.length - 1] ^= 1;
    expect(() => open(file, PASSWORD)).toThrow('endommagé');
    expect(() => open(Buffer.from('autre chose'), PASSWORD)).toThrow('n’est pas une sauvegarde');
  });

  it('refuses a short password and unknown types', () => {
    expect(() => seal(backup, 'court')).toThrow('12 caractères');
    expect(() => encode({ a: new Date() }, 'x')).toThrow('x.a');
  });
});
