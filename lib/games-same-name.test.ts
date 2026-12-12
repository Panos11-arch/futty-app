// Same-name footballers (12 December): the guess list is one row per name;
// names compare with accents and case ignored, as the server's
// footballer_search_key; a shared name is shown plain in the guess lists.
import { footballerNameKey, guessName, hasSharedName } from '@/lib/games';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

it('compares names with accents, case and punctuation ignored', () => {
  expect(footballerNameKey('Pépe')).toBe(footballerNameKey('PEPE'));
  expect(footballerNameKey('Luis  Suárez')).toBe('luis suarez');
  expect(footballerNameKey('N’Golo Kanté')).toBe('n golo kante');
  expect(footballerNameKey('Fred')).not.toBe(footballerNameKey('Freddy'));
});

it('a name is shared when the server gives it a country ("Pepe (Brazil)")', () => {
  expect(hasSharedName({ name: 'Pepe', displayName: 'Pepe (Brazil)' })).toBe(true);
  expect(hasSharedName({ name: 'Xavi', displayName: 'Xavi' })).toBe(false);
  expect(hasSharedName({ name: 'Xavi' })).toBe(false);
});

it('a guess shows the plain name when it is shared, else the display name', () => {
  expect(guessName({ name: 'Pepe', displayName: 'Pepe (Brazil)' })).toBe('Pepe');
  expect(guessName({ name: 'Xavi', displayName: 'Xavi' })).toBe('Xavi');
});
