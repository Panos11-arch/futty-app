import { render, screen } from '@testing-library/react-native';

import { i18n } from '@/lib/i18n';

import { FootballerFlag } from './footballer-flag';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

it.each([
  ['ES', 'Spain'],
  ['GB-ENG', 'England'],
  ['FRG', 'West Germany'],
])('%s: the round flag, named for VoiceOver', async (countryCode, nationality) => {
  await render(<FootballerFlag footballer={{ countryCode, nationality }} size={24} testID="f" />);
  expect(screen.getByTestId('f').props.accessibilityLabel).toBe(nationality);
});

it('a code without a nationality name is named by the country', async () => {
  await render(<FootballerFlag footballer={{ countryCode: 'ES', nationality: null }} size={24} />);
  expect(screen.getByLabelText('Flag of Spain')).toBeTruthy();
});

it.each([null, undefined, '', 'QQQ'])('no known country (%s): nothing, not even a placeholder', async (countryCode) => {
  await render(<FootballerFlag footballer={{ countryCode, nationality: null }} size={24} testID="f" />);
  expect(screen.toJSON()).toBeNull();
});

it('VoiceOver hears the country in the language shown (WORDS-GREEK-GAMES)', async () => {
  await i18n.changeLanguage('el');
  try {
    await render(<FootballerFlag footballer={{ countryCode: 'AR', nationality: 'Argentina' }} size={24} testID="f" />);
    expect(screen.getByTestId('f').props.accessibilityLabel).toBe('Αργεντινή');
  } finally {
    await i18n.changeLanguage('en');
  }
});
