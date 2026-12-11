// LANGUAGE (Panos, 11 December): Settings › Language. The first row shows the
// current choice and opens a sheet titled «Γλώσσα / Language» with Ελληνικά,
// English and Same as the phone (the default) as one radio group. A tap
// switches the whole app at once; the choice is stored on this phone only.
import '../account/mocks';

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import SettingsScreen from '@/app/account/settings/index';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { currentLanguage, i18n, languageChoice, setLanguage } from '@/lib/i18n';

import { CASES, expectNoSidewaysScroll, expectNotCut, palette, show } from '../r4c/scale';

let mockTag = 'el-GR';
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: mockTag, languageCode: mockTag.slice(0, 2) }] }));
jest.mock('@/lib/auth-storage', () => {
  const map = new Map<string, string>();
  return {
    authStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  };
});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: jest.fn() }) }));
jest.mock('@/lib/account', () => ({ deleteMyAccount: jest.fn() }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));

beforeEach(async () => {
  mockTag = 'el-GR';
  await act(async () => {
    setLanguage('phone');
  });
});

const byId = (testID: string) => screen.getByTestId(testID, { includeHiddenElements: true });
const openSheet = () => fireEvent.press(screen.getByTestId('settings-language'));

describe('the Language row', () => {
  it('is the first row, with a globe in a night circle and the current choice, in Greek on a Greek phone', async () => {
    await show(<SettingsScreen />, 'light', 1, 1);
    expect(currentLanguage()).toBe('el');
    const rows = screen.getAllByRole('button').map((row) => row.props.testID);
    expect(rows[0]).toBe('settings-language');
    expect(screen.getByText('Γλώσσα')).toBeTruthy();
    expect(byId('settings-language-value').props.children).toBe('Όπως το τηλέφωνο');
    expect(screen.getByTestId('settings-language').props.accessibilityLabel).toBe('Γλώσσα, Όπως το τηλέφωνο');
    expect(flatStyle(byId('settings-language-circle')).backgroundColor).toBe(palette('light').night);
    expect(flatStyle(screen.getByTestId('settings-language')).borderRadius).toBe(radius.pill);
  });

  it('is in English on an English phone', async () => {
    mockTag = 'en-GB';
    await act(async () => {
      setLanguage('phone');
    });
    await show(<SettingsScreen />, 'light', 1, 1);
    expect(screen.getByText('Language')).toBeTruthy();
    expect(byId('settings-language-value').props.children).toBe('Same as the phone');
  });
});

describe('the language sheet', () => {
  it('opens on a tap, titled the same in both languages, with the three choices as a radio group', async () => {
    await show(<SettingsScreen />, 'light', 1, 1);
    await openSheet();
    expect(screen.getByTestId('language-sheet')).toBeTruthy();
    expect(screen.getByText('Γλώσσα / Language')).toBeTruthy();
    const group = screen.getByTestId('language-choices');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(group.props.accessibilityLabel).toBe('Γλώσσα / Language');
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Ελληνικά', 'English', 'Όπως το τηλέφωνο']);
    expect(screen.getByText('Αλλάζει μαζί με τη γλώσσα του τηλεφώνου')).toBeTruthy();
    expect(screen.getByTestId('language-phone').props.accessibilityHint).toBe('Αλλάζει μαζί με τη γλώσσα του τηλεφώνου');
    expect(screen.getByTestId('language-footer').props.children).toBe(
      'Αλλάζει αμέσως. Τα email και οι ειδοποιήσεις έρχονται κι αυτά στη γλώσσα που διαλέγεις.',
    );
  });

  it('announces Same as the phone as picked by default, filled night with the green check', async () => {
    await show(<SettingsScreen />, 'dark', 1, 1);
    await openSheet();
    const phone = screen.getByTestId('language-phone');
    expect(phone.props.accessibilityState).toMatchObject({ checked: true });
    expect(flatStyle(phone).backgroundColor).toBe(palette('dark').selectedFill);
    expect(flatStyle(phone).borderRadius).toBe(radius.pill);
    expect(byId('language-phone-check')).toBeTruthy();
    for (const id of ['language-el', 'language-en']) {
      expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ checked: false });
      expect(flatStyle(screen.getByTestId(id)).backgroundColor).toBe(palette('dark').surface);
    }
  });

  it('English switches the whole app at once, stays open, and the row shows it', async () => {
    await show(<SettingsScreen />, 'light', 1, 1);
    await openSheet();
    await fireEvent.press(screen.getByTestId('language-en'));
    expect(currentLanguage()).toBe('en');
    expect(languageChoice()).toBe('en');
    expect(screen.getByTestId('language-en').props.accessibilityState).toMatchObject({ checked: true });
    // The sheet's own words switch too; the language names stay in their own language.
    expect(screen.getByText('Γλώσσα / Language')).toBeTruthy();
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Ελληνικά', 'English', 'Same as the phone']);
    expect(screen.getByTestId('language-footer').props.children).toBe('Changes at once. Emails and notifications follow it too.');
    expect(screen.getByText('Privacy')).toBeTruthy();
    expect(byId('settings-language-value').props.children).toBe('English');
  });

  it('Ελληνικά on an English phone switches to Greek; Same as the phone follows the phone again', async () => {
    mockTag = 'en-GB';
    await act(async () => {
      setLanguage('phone');
    });
    await show(<SettingsScreen />, 'light', 1, 1);
    await openSheet();
    await fireEvent.press(screen.getByTestId('language-el'));
    expect(currentLanguage()).toBe('el');
    expect(screen.getByText('Απόρρητο')).toBeTruthy();
    expect(byId('settings-language-value').props.children).toBe('Ελληνικά');

    await fireEvent.press(screen.getByTestId('language-phone'));
    expect(languageChoice()).toBe('phone');
    expect(currentLanguage()).toBe('en');
    expect(screen.getByText('Privacy')).toBeTruthy();
    expect(byId('settings-language-value').props.children).toBe('Same as the phone');
  });

  it('a tap on the picked choice changes nothing', async () => {
    await show(<SettingsScreen />, 'light', 1, 1);
    await openSheet();
    const change = jest.spyOn(i18n, 'changeLanguage');
    await fireEvent.press(screen.getByTestId('language-phone'));
    expect(change).not.toHaveBeenCalled();
    change.mockRestore();
  });

  it('closes with ✕', async () => {
    await show(<SettingsScreen />, 'light', 1, 1);
    await openSheet();
    expect(screen.getByTestId('language-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Κλείσιμο'));
    await waitFor(() => expect(screen.queryByTestId('language-sheet')).toBeNull());
    expect(languageChoice()).toBe('phone');
  });
});

describe.each(['el', 'en'] as const)('%s: at every size, light and dark', (language) => {
  it.each(CASES)('%s, %s: nothing is cut, and the value moves under the label at large text', async (scheme, label, slider, phone) => {
    await act(async () => {
      setLanguage(language);
    });
    await show(<SettingsScreen />, scheme, slider, phone);
    const rowLabel = language === 'el' ? 'Γλώσσα' : 'Language';
    const value = language === 'el' ? 'Ελληνικά' : 'English';
    expectNotCut(rowLabel);
    expectNotCut(value);
    expectNoSidewaysScroll();
    // Under the label from 120% (components/games/use-text-scale.ts), before the chevron at 100%.
    const valueNode = byId('settings-language-value');
    expect(valueNode.parent === screen.getByText(rowLabel).parent).toBe(label !== '100%');

    await openSheet();
    for (const name of ['Ελληνικά', 'English']) for (const node of screen.getAllByText(name)) expect(node.props.numberOfLines ?? 0).toBe(0);
    expectNotCut(language === 'el' ? 'Όπως το τηλέφωνο' : 'Same as the phone');
    expectNotCut(language === 'el' ? 'Αλλάζει μαζί με τη γλώσσα του τηλεφώνου' : 'Changes with the phone’s language');
  });
});
