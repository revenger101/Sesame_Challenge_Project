import { counted, pluralOf } from './plural';

describe('counted', () => {
  it('uses the singular for 0 and 1', () => {
    expect(counted(0, 'étudiant')).toBe('0 étudiant');
    expect(counted(1, 'étudiant')).toBe('1 étudiant');
    expect(counted(2, 'étudiant')).toBe('2 étudiants');
  });

  it('derives regular plurals and leaves invariable nouns alone', () => {
    expect(counted(3, 'créneau')).toBe('3 créneaux');
    expect(counted(3, 'rendez-vous')).toBe('3 rendez-vous');
  });

  it('takes an explicit plural for phrases', () => {
    expect(counted(2, 'créneau à venir', 'créneaux à venir')).toBe('2 créneaux à venir');
    expect(pluralOf(1, 'est incomplet', 'sont incomplets')).toBe('est incomplet');
  });
});
