// N4b-1a: Edit profile (N4b-3's screen, still English) shows the username
// rules from lib/username, so they follow the phone's language as soon as it
// switches. Only the call changed in app/edit-profile.tsx (decision 3,
// Anghelo, 8 December). Mocks as in tests/profile/edit-profile.test.tsx.
import { fireEvent, render, screen } from '@testing-library/react-native';

import EditProfileScreen from '@/app/edit-profile';
import { withTheme } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/phone-field', () => ({ PhoneField: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isUsernameAvailable: jest.fn(() => Promise.resolve(true)) }) }));
// One object for every render, as the profile hook gives (a new one each
// render would loop Edit profile's effect).
const mockProfile = {
  status: 'ready',
  profile: {
    id: 'me',
    username: 'dimi',
    full_name: 'Dimi Card',
    phone: null,
    gender: null,
    bio: null,
    city: null,
    position: 'Midfielder',
    preferred_foot: 'Right',
    favourite_player: 'Iniesta',
    preferred_days: [],
    preferred_times: [],
    show_phone_publicly: false,
  },
};
jest.mock('@/lib/use-profile', () => ({
  ...jest.requireActual('@/lib/use-profile'),
  useProfile: () => mockProfile,
  updateProfile: jest.fn(async () => ({ error: null })),
}));

afterEach(() => i18n.changeLanguage('en'));

async function breakTheRules() {
  await render(withTheme(<EditProfileScreen />));
  // N4b-3b: Edit profile's own words are in Greek too now.
  await fireEvent.changeText(screen.getByLabelText(/^(Username|Όνομα χρήστη)$/), 'μαρία');
  await fireEvent.press(screen.getByTestId('edit-profile-save'));
  return screen.getByTestId('edit-profile-username-error');
}

describe('Edit profile: the username rules', () => {
  it('in English, word for word as before', async () => {
    expect(await breakTheRules()).toHaveTextContent('Usernames are 3–24 characters, letters, numbers and underscores only.');
    await screen.unmount();
  });

  it('in Greek after the language switches', async () => {
    await i18n.changeLanguage('el');
    expect(await breakTheRules()).toHaveTextContent(
      'Το όνομα χρήστη έχει 3–24 χαρακτήρες: μόνο λατινικά γράμματα, αριθμούς και κάτω παύλες.',
    );
    await screen.unmount();
  });
});
