// N4b-3b: Edit profile and Edit avatar in Greek. Greek words present, no
// English of this step left, light and dark, at 100% and 200% (slider and
// phone). The values Edit profile saves stay English (the database checks
// them): a Greek chip saves its English value. English is pinned by
// tests/profile's own tests.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import EditAvatarScreen from '@/app/edit-avatar';
import EditProfileScreen from '@/app/edit-profile';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft } from './greek-check';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/phone-field', () => ({ PhoneField: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
  // Draws the header buttons so Cancel can be read; records the title.
  Stack: {
    Screen: ({ options }: { options?: { title?: string; headerLeft?: () => ReactNode } }) => {
      if (options?.title) mockTitles.push(options.title);
      return options?.headerLeft ? options.headerLeft() : null;
    },
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isUsernameAvailable: jest.fn(() => Promise.resolve(true)) }) }));
jest.mock('@/lib/avatar-builder', () => ({
  ...jest.requireActual<typeof import('@/lib/avatar-builder')>('@/lib/avatar-builder'),
  canPickFacialHair: () => Promise.resolve(true),
}));
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, props),
    SvgXml: (props: object) => React.createElement(View, props),
  };
});

const mockTitles: string[] = [];
const PROFILE = {
  id: 'me',
  username: 'dimi',
  full_name: 'Δήμητρα Χριστοδούλου-Παπαδοπούλου',
  phone: null,
  gender: 'Female',
  bio: null,
  city: 'Limassol',
  position: 'Midfielder',
  preferred_foot: 'Right',
  favourite_player: 'Iniesta',
  preferred_days: ['mon'],
  preferred_times: ['evening'],
  show_phone_publicly: false,
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  avatar_player: null,
};
let mockProfile: Record<string, unknown>;
const mockUpdate = jest.fn();
jest.mock('@/lib/use-profile', () => ({
  ...jest.requireActual('@/lib/use-profile'),
  useProfile: () => mockProfile,
  updateProfile: (...args: unknown[]) => mockUpdate(...args),
}));

beforeEach(async () => {
  await i18n.changeLanguage('el');
  mockProfile = { status: 'ready', profile: PROFILE, reload: jest.fn() };
  mockUpdate.mockReset().mockResolvedValue({ error: null });
  mockTitles.length = 0;
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

const selected = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.selected;

describe('Edit profile in Greek', () => {
  it('every label and choice in Greek; the saved choices are selected', async () => {
    await show(<EditProfileScreen />, 'light', 1, 1);
    for (const word of [
      'Όνομα χρήστη',
      'Ονοματεπώνυμο',
      'Αριθμός τηλεφώνου',
      'Δείξε τον αριθμό μου',
      'Φύλο',
      'Περιγραφή',
      'Πόλη',
      'Θέση',
      'Δυνατό πόδι',
      'Αγαπημένο ίνδαλμα',
      'Προτιμώμενες μέρες',
      'Προτιμώμενες ώρες',
      'Άνδρας',
      'Γυναίκα',
      'Προτιμώ να μην πω',
      'Λευκωσία',
      'Λεμεσός',
      'Τέρμα',
      'Άμυνα',
      'Κέντρο',
      'Επίθεση',
      'Αριστερό',
      'Δεξί',
      'Και τα δύο',
      'Πρωί',
      'Απόγευμα',
      'Βράδυ',
      'Αποθήκευση αλλαγών',
    ]) {
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    }
    // The testIDs stay English (Maestro), the selected chips are filled and say so.
    expect(selected('edit-profile-gender-female')).toBe(true);
    expect(selected('edit-profile-city-limassol')).toBe(true);
    expect(selected('edit-profile-position-midfielder')).toBe(true);
    expect(selected('edit-profile-foot-right')).toBe(true);
    expect(selected('edit-profile-time-evening')).toBe(true);
    expect(screen.getByTestId('edit-profile-day-mon').props.accessibilityLabel).toBe('Δευτέρα');
    expect(screen.getByLabelText('Δείξε τον αριθμό μου σε άλλους παίκτες')).toBeTruthy();
    expect(screen.getByPlaceholderText('Για σένα')).toBeTruthy();
    expect(screen.getByLabelText('Επεξεργασία άβαταρ')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('the two letters in each day circle, Monday first', async () => {
    await show(<EditProfileScreen />, 'light', 1, 1);
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => screen.getByTestId(`edit-profile-day-${d}`));
    expect(days.map((d) => d.props.accessibilityLabel)).toEqual([
      'Δευτέρα',
      'Τρίτη',
      'Τετάρτη',
      'Πέμπτη',
      'Παρασκευή',
      'Σάββατο',
      'Κυριακή',
    ]);
    for (const short of ['Δε', 'Τρ', 'Τε', 'Πε', 'Πα', 'Σα', 'Κυ']) expect(screen.getByText(short)).toBeTruthy();
  });

  it('a Greek chip saves its English value', async () => {
    await show(<EditProfileScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByText('Λευκωσία'));
    await fireEvent.press(screen.getByText('Άμυνα'));
    await fireEvent.press(screen.getByText('Και τα δύο'));
    await fireEvent.press(screen.getByText('Άλλο'));
    await fireEvent.press(screen.getByTestId('edit-profile-save'));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(mockUpdate.mock.calls[0][1]).toMatchObject({ city: 'Nicosia', position: 'Defender', preferred_foot: 'Both', gender: 'Other' });
  });

  it('a profile that could not load: one Greek line and Try again', async () => {
    mockProfile = { status: 'error', reload: jest.fn() };
    await show(<EditProfileScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση του προφίλ σου.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
  });

  it('loading: the skeleton, no English', async () => {
    mockProfile = { status: 'loading', reload: jest.fn() };
    await show(<EditProfileScreen />, 'light', 1, 1);
    expect(screen.getByTestId('edit-profile-skeleton')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it.each(CASES)('%s, %s: Greek, nothing cut, the button on one line', async (scheme, _l, slider, phone) => {
    await show(<EditProfileScreen />, scheme, slider, phone);
    expect(englishLeft()).toEqual([]);
    for (const word of ['Προτιμώ να μην πω', 'Τέρμα', 'Αγαπημένο ίνδαλμα']) expectNotCut(word);
    // A button's label is never shrunk or cut; it has no line limit.
    expectNotCut('Αποθήκευση αλλαγών');
    expect(screen.getByText('Αποθήκευση αλλαγών').props.adjustsFontSizeToFit).toBeUndefined();
  });
});

describe('Edit avatar in Greek', () => {
  async function open(scheme: 'light' | 'dark' = 'light', slider = 1, phone = 1) {
    await show(<EditAvatarScreen />, scheme, slider, phone);
    await act(async () => {});
  }

  it('the title, every row, colour and button in Greek', async () => {
    await open();
    expect(mockTitles).toContain('Επεξεργασία άβαταρ');
    for (const word of ['Επιδερμίδα', 'Μαλλιά', 'Χρώμα μαλλιών', 'Γένια', 'Φανέλα', 'Δεύτερο χρώμα', 'Σχέδιο', 'Κανένα', 'Κοντά ίσια', 'Μονόχρωμη', 'Ρίγες', 'Άκυρο', 'Αποθήκευση άβαταρ', 'Χρήση αρχικών']) {
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId('edit-avatar-primary-kitRed').props.accessibilityLabel).toBe('Φανέλα, Κόκκινο');
    expect(screen.getByTestId('edit-avatar-secondary-kitSky').props.accessibilityLabel).toBe('Δεύτερο χρώμα, Γαλάζιο');
    expect(screen.getByTestId('edit-avatar-skin-tone1').props.accessibilityLabel).toBe('Επιδερμίδα, Απόχρωση 1');
    expect(screen.getByTestId('edit-avatar-hair-colour-black').props.accessibilityLabel).toBe('Χρώμα μαλλιών, Μαύρα');
    expect(screen.getByLabelText('Μικρότερος αριθμός')).toBeTruthy();
    expect(screen.getByLabelText('Μεγαλύτερος αριθμός')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('a shirt number out of range: the Greek line', async () => {
    await open();
    await fireEvent.changeText(screen.getByTestId('edit-avatar-number'), '');
    expect(screen.getByText('Διάλεξε αριθμό από 1 έως 99.')).toBeTruthy();
  });

  it('a refused save: the Greek line and Try again', async () => {
    mockUpdate.mockResolvedValue({ error: { message: 'avatar_facial_hair_adults_only' } });
    await open();
    await fireEvent.press(screen.getByTestId('edit-avatar-save'));
    expect(await screen.findByText('Τα γένια είναι μόνο για 18+. Διάλεξε «Κανένα» και αποθήκευσε.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
  });

  it('missing and error states in Greek', async () => {
    mockProfile = { status: 'missing', reload: jest.fn() };
    await open();
    expect(screen.getByText('Το προφίλ δεν βρέθηκε. Δοκίμασε να εγγραφείς ξανά.')).toBeTruthy();
    await act(async () => screen.unmount());
    mockProfile = { status: 'error', reload: jest.fn() };
    await open();
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση του προφίλ σου.')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: Greek, choices and buttons never cut', async (scheme, _l, slider, phone) => {
    await open(scheme, slider, phone);
    expect(englishLeft()).toEqual([]);
    for (const word of ['Τούφα στο πλάι', 'Οριζόντιες ρίγες', 'Χρήση αρχικών']) expectNotCut(word);
  });
});
