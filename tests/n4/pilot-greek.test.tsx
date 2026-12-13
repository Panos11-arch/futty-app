// N4 pilot: Account › Settings (and its five screens) and Help in Greek, at
// 100% and 200% (the app's slider and the phone's text size), light and dark.
// Every word comes from lib/i18n/el.json: the title is Greek, no English word
// of the pilot is left on screen or read by VoiceOver, and nothing is cut
// ("…", a line limit or shrinking text). Greek words are longer; whether one
// breaks mid-word is only visible on a phone (asked of Panos in the PR).
import '../account/mocks';

import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import HelpScreen from '@/app/account/help';
import AccessibilityScreen from '@/app/account/settings/accessibility';
import AppearanceScreen from '@/app/account/settings/appearance';
import SettingsScreen from '@/app/account/settings/index';
import NotificationSettingsScreen from '@/app/account/settings/notifications';
import PrivacySettingsScreen from '@/app/account/settings/privacy';
import SecuritySettingsScreen from '@/app/account/settings/security';
import { i18n } from '@/lib/i18n';
import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

import { CASES, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: jest.fn() }) }));
jest.mock('@/lib/account', () => ({ deleteMyAccount: jest.fn() }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({
    status: 'ready',
    profile: { id: 'me', username: 'ann', role: 'player', is_premium: false, show_phone_publicly: false },
    reload: jest.fn(),
  }),
  updateProfile: jest.fn(),
}));
let mockLockLabel = 'fingerprint';
jest.mock('@/lib/app-lock', () => ({
  useAppLock: () => ({ supported: true, enabled: false, label: mockLockLabel, setEnabled: jest.fn() }),
}));
jest.mock('@/lib/futty-ai', () => ({ FUTTY_AI_HREF: '/futty-ai' }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/lib/use-notification-settings', () => ({
  useNotificationSettings: () => ({
    status: 'ready',
    sections: [
      { key: 'games', types: ['match_reminder_24h', 'match_score_mismatch', 'venue_player_requested'] },
      { key: 'follows', types: ['followed_team_opponent_wanted'] },
      { key: 'other', types: ['brand_new_thing'] },
    ],
    alwaysSent: ['cancellation_fee_failed', 'debt_created'],
    settings: {},
    quietHours: { starts: '23:00', ends: '07:00' },
    setEnabled: jest.fn(),
    saveQuietHours: jest.fn(),
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/whatsapp', () => ({
  ...jest.requireActual('@/lib/whatsapp'),
  getWhatsAppState: () =>
    Promise.resolve({
      state: { enabled: true, phone: '+35799123456', types: ['match_reminder_24h', 'match_after_game'], channels: {} },
      error: null,
    }),
}));
jest.mock('@/lib/preferences', () => ({
  preferences: { isPushNotificationsEnabled: () => true, setPushNotificationsEnabled: jest.fn() },
}));
jest.mock('@/lib/push-notifications', () => ({
  registerForPushNotifications: jest.fn(),
  unregisterPushNotifications: jest.fn(),
}));
jest.mock('@/lib/next-game-sync', () => ({ syncNextGame: jest.fn() }));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));

type Tree = { [key: string]: string | Tree };
function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flatten(value, full) };
  }, {});
}
const EN = flatten(en as Tree);
const EL = flatten(el as Tree);
/** English words the Greek file changes (names like "WhatsApp" or "Premium" are the same in both). */
const ENGLISH_ONLY = new Set(Object.keys(EN).filter((k) => EN[k] !== EL[k]).map((k) => EN[k]));

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
function walk(node: Node | Node[] | string | null, visit: (n: Node) => void) {
  if (!node || typeof node === 'string') return;
  if (Array.isArray(node)) return node.forEach((n) => walk(n, visit));
  visit(node);
  (node.children ?? []).forEach((c) => walk(c, visit));
}
const textOf = (n: Node | string): string => (typeof n === 'string' ? n : (n.children ?? []).map(textOf).join(''));

/** Every line on screen and every label VoiceOver reads. */
function everything() {
  const lines: string[] = [];
  walk(screen.toJSON() as Node | Node[] | null, (n) => {
    if (n.type === 'Text') lines.push(textOf(n));
    for (const prop of ['accessibilityLabel', 'placeholder']) {
      if (typeof n.props[prop] === 'string') lines.push(n.props[prop] as string);
    }
  });
  return lines;
}

function expectAllGreek() {
  const english = everything().filter((line) => ENGLISH_ONLY.has(line));
  expect(english).toEqual([]);
}

function expectNothingCut() {
  walk(screen.toJSON() as Node | Node[] | null, (n) => {
    if (n.type !== 'Text') return;
    expect({ text: textOf(n), lines: n.props.numberOfLines ?? 0 }).toEqual({ text: textOf(n), lines: 0 });
    expect(n.props.adjustsFontSizeToFit).toBeFalsy();
    expect(n.props.ellipsizeMode).toBeUndefined();
    expect(textOf(n)).not.toContain('…');
  });
}

const title = () => (globalThis as { mockScreenOptions?: { title?: string } }).mockScreenOptions?.title;

const SCREENS: [string, () => ReactElement, string, string[]][] = [
  ['Settings', () => <SettingsScreen />, 'Ρυθμίσεις', ['Απόρρητο', 'Ειδοποιήσεις', 'Ασφάλεια', 'Εμφάνιση', 'Προσβασιμότητα', 'Διαγραφή λογαριασμού']],
  [
    'Privacy',
    () => <PrivacySettingsScreen />,
    'Απόρρητο',
    ['Εμφάνιση τηλεφώνου στο προφίλ', 'Τα γήπεδα όπου κλείνεις βλέπουν το κινητό σου, για να επικοινωνούν μαζί σου για την κράτηση'],
  ],
  ['Security', () => <SecuritySettingsScreen />, 'Ασφάλεια', ['Κλείδωμα με δακτυλικό αποτύπωμα']],
  ['Appearance', () => <AppearanceScreen />, 'Εμφάνιση', ['Σύστημα', 'Φωτεινή', 'Σκοτεινή']],
  ['Accessibility', () => <AccessibilityScreen />, 'Προσβασιμότητα', ['Μέγεθος κειμένου', 'Γραμματοσειρά για δυσλεξία', 'Για αχρωματοψία']],
  [
    'Notifications',
    () => <NotificationSettingsScreen />,
    'Ειδοποιήσεις',
    [
      'Ειδοποιήσεις push',
      'Οι αγώνες σου',
      'Ομάδες που ακολουθείς',
      'Άλλα',
      'Τα σκορ των αρχηγών διαφέρουν',
      'Ομάδα ζητά άτομο από το γήπεδό σου',
      'Στέλνονται πάντα',
      'Υπενθυμίσεις WhatsApp',
      'Ο αριθμός σου στο WhatsApp',
      'Και τα δύο',
      'Ώρες ησυχίας',
      'Έναρξη',
      'Λήξη',
      'Ώρα Κύπρου · λήγει την επόμενη μέρα',
    ],
  ],
  ['Help', () => <HelpScreen />, 'Βοήθεια', ['Ρώτα την Τίνα', 'Πώς λειτουργεί το Futty', 'Επικοινωνία', 'Ακολούθησε το Futty', 'Συχνές ερωτήσεις', 'Πώς κλείνω γήπεδο;']],
];

beforeEach(async () => {
  mockLockLabel = 'fingerprint';
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe.each(SCREENS)('%s in Greek', (_name, ui, greekTitle, words) => {
  it.each(CASES)('%s at %s: Greek title and words, no English left, nothing cut', async (scheme, _label, slider, phone) => {
    (globalThis as { mockScreenOptions?: unknown }).mockScreenOptions = undefined;
    await show(ui(), scheme, slider, phone);
    await screen.findByText(words[words.length - 1]);
    expect(title()).toBe(greekTitle);
    for (const word of words) expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    expectAllGreek();
    expectNothingCut();
    await screen.unmount();
  });
});

describe('details in Greek', () => {
  it('the time rows read their label and time in Greek, and keep their testIDs', async () => {
    await show(<NotificationSettingsScreen />, 'light', 1, 1);
    await screen.findByTestId('quiet-start');
    expect(screen.getByTestId('quiet-start').props.accessibilityLabel).toBe('Έναρξη: 23:00');
    expect(screen.getByTestId('quiet-end').props.accessibilityLabel).toBe('Λήξη: 07:00');
    expect(screen.getByLabelText('Μία μέρα πριν από αγώνα μέσω')).toBeTruthy();
    await screen.unmount();
  });

  it('an unknown notification type still shows its name rather than nothing', async () => {
    await show(<NotificationSettingsScreen />, 'light', 1, 1);
    expect(await screen.findByText('Brand new thing')).toBeTruthy();
    await screen.unmount();
  });

  it('Face ID keeps Apple’s name in Greek', async () => {
    mockLockLabel = 'Face ID';
    await show(<SecuritySettingsScreen />, 'light', 1, 1);
    expect(screen.getByText('Κλείδωμα με Face ID')).toBeTruthy();
    await screen.unmount();
  });

  it('a question opens in place with its Greek answer', async () => {
    await show(<HelpScreen />, 'dark', 2, 1);
    await fireEvent.press(screen.getByText('Ποιος βλέπει τον αριθμό τηλεφώνου μου;'));
    expect(screen.getByText(/^Τα γήπεδα όπου κλείνεις βλέπουν το κινητό σου/)).toBeTruthy();
    expectNothingCut();
    await screen.unmount();
  });

  it('Follow Futty is read out in Greek, as one sentence per site', async () => {
    await show(<HelpScreen />, 'light', 1, 1);
    const labels = everything().filter((l) => l.startsWith('Ακολούθησε το Futty στο'));
    expect(labels.length).toBeGreaterThan(0);
    await screen.unmount();
  });

  it('switches back to English when the phone does', async () => {
    await i18n.changeLanguage('en');
    await show(<SettingsScreen />, 'light', 1, 1);
    expect(title()).toBe('Settings');
    expect(screen.getByText('Delete account')).toBeTruthy();
    await screen.unmount();
  });
});
