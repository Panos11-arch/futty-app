// N4b-5b: the Leagues tab's all-caps labels. Greek capitals carry no accent,
// and a vowel pair the accent kept apart keeps apart with a dialytika.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

import { allCaps } from '@/components/match/competition-row';

describe('allCaps', () => {
  it('English is plain capitals, word for word', () => {
    expect(allCaps('Pinned (1)')).toBe('PINNED (1)');
    expect(allCaps('All')).toBe('ALL');
  });

  it('Greek capitals drop the accent', () => {
    expect(allCaps('Όλα')).toBe('ΟΛΑ');
    expect(allCaps('Καρφιτσωμένα (1)')).toBe('ΚΑΡΦΙΤΣΩΜΕΝΑ (1)');
    expect(allCaps('Πρωτάθλημα')).toBe('ΠΡΩΤΑΘΛΗΜΑ');
  });

  it('a dropped accent on a vowel pair gives the second vowel a dialytika', () => {
    expect(allCaps('Ρολόι')).toBe('ΡΟΛΟΪ');
    expect(allCaps('Τρόλεϊ')).toBe('ΤΡΟΛΕΪ');
    expect(allCaps('Μάιος')).toBe('ΜΑΪΟΣ');
    expect(allCaps('πλάι')).toBe('ΠΛΑΪ');
    expect(allCaps('άυλος')).toBe('ΑΫΛΟΣ');
  });

  it('a pair that is one sound keeps no dialytika', () => {
    expect(allCaps('Είναι')).toBe('ΕΙΝΑΙ');
    expect(allCaps('Αύριο')).toBe('ΑΥΡΙΟ');
    expect(allCaps('ουρά')).toBe('ΟΥΡΑ');
    expect(allCaps('παιδί')).toBe('ΠΑΙΔΙ');
  });

  it('ΐ and ΰ keep their dialytika', () => {
    expect(allCaps('Πρωτεΐνη')).toBe('ΠΡΩΤΕΪΝΗ');
  });
});
