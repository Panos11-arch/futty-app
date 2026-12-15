// N4b-shared: screen titles, tabs and navigation in Greek. The tab bar, the
// root layout's titles, the header, the player card sheet and the lib lines
// they use, on a Greek phone; and the language read at render, never frozen
// when a file is imported. English is pinned by each file's own tests.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import type { ReactElement, ReactNode } from 'react';
import { Modal, View } from 'react-native';

import { CASES, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<typeof import('@/lib/auth')>('@/lib/auth'),
  useAuth: () => ({ session: { user: { id: 'me' } }, user: null, initializing: false, isRecovering: false, signOut: jest.fn() }),
}));
jest.mock('@/lib/app-lock', () => ({ useAppLock: () => ({ locked: false }) }));
jest.mock('@/lib/auth-providers', () => ({ useNeedsProfileSetup: () => false }));
jest.mock('@/lib/age', () => ({ useAgeStatus: () => 'ok' }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: false }, reload: jest.fn() }),
}));
jest.mock('@/lib/use-notifications', () => ({ useNotifications: () => ({ unreadCount: mockUnread.count }) }));
const mockUnread = { count: 0 };
jest.mock('@/lib/sentry', () => ({ Sentry: { wrap: (component: unknown) => component } }));
jest.mock('@/lib/wallet-pay', () => ({ APPLE_PAY_MERCHANT_ID: 'merchant.test' }));
jest.mock('@stripe/stripe-react-native', () => ({ StripeProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('@/lib/push-tap', () => ({ PushTapHandler: () => null }));
jest.mock('@/components/premium-icon-sync', () => ({ PremiumIconSync: () => null }));
jest.mock('@/components/language-sync', () => ({ LanguageSync: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
  SafeAreaView: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-qrcode-svg', () => () => null);
// app/_layout.tsx imports it only for its side effect; RootNavigator needs none.
jest.mock('react-native-reanimated', () => ({}));
// The launch animation (app/_layout.tsx) is tested in tests/launch.
jest.mock('@/components/launch/kickoff-splash', () => ({ KickoffSplash: () => null }));

// The root layout's Stack, recorded: each screen's options as the layout
// builds them on this render.
const mockScreens = new Map<string, unknown>();
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: ReactNode }) => children;
  Stack.Screen = ({ name, options }: { name: string; options?: unknown }) => {
    mockScreens.set(name, options);
    return null;
  };
  Stack.Protected = ({ children }: { children: ReactNode }) => children;
  return { Stack, router: { push: jest.fn() }, useFocusEffect: jest.fn() };
});

const mockCard = { load: { status: 'error' } as unknown };
jest.mock('@/lib/player-card', () => ({
  ...jest.requireActual('@/lib/player-card'),
  fetchMyPlayerCard: () => Promise.resolve(mockCard.load),
}));

/* eslint-disable import/first */
import { RootNavigator } from '@/app/_layout';
import { AppHeader } from '@/components/navigation/app-header';
import { HeaderTitle } from '@/components/navigation/header-title';
import { CardQrFullScreen } from '@/components/navigation/card-qr-full-screen';
import { FuttyTabBar } from '@/components/navigation/futty-tab-bar';
import { cardLoadFailed, MyCardSheet } from '@/components/navigation/my-card-sheet';
import { loadWithFile, withTheme } from '@/components/ui/test-utils';
import { readFunctionError } from '@/lib/edge-functions';
import { i18n, t } from '@/lib/i18n';
import { describeLinkError, describeRedeem, futtyInviteMessage } from '@/lib/invite-links';
import { tabAccessibilityLabel, tabsBackTitle, VISIBLE_TABS } from '@/lib/navigation-a11y';
import { PLAY_SEGMENTS } from '@/lib/play-segments';
import { savedSearchDetail, savedSearchErrorMessage, savedSearchTitle, WEEKDAYS } from '@/lib/saved-searches';
import { textWidth } from '@/tests/font-metrics';
/* eslint-enable import/first */

loadWithFile(Image, Modal);

const GREEK = /[Ͱ-Ͽ]/;
/** English words a Greek screen must not show (the old titles and labels). */
const ENGLISH = /\b(Home|Community|Rankings|Profile|My card|Notifications|Account|Leagues|Play|Close|Share|Edit|Try again)\b/;

afterEach(async () => {
  await i18n.changeLanguage('en');
  mockUnread.count = 0;
});

describe('lib lines in Greek', () => {
  beforeEach(() => i18n.changeLanguage('el'));

  it('the tab names match Help and the plan: Αρχική, Κοινότητα, Η κάρτα μου, Κατάταξη, Προφίλ', () => {
    expect(VISIBLE_TABS.map((tab) => tab.title)).toEqual(['Αρχική', 'Κοινότητα', 'Η κάρτα μου', 'Κατάταξη', 'Προφίλ']);
    expect(tabAccessibilityLabel(VISIBLE_TABS[1].title, 1, 'ios')).toBe('Κοινότητα, καρτέλα, 2 από 5');
    expect(tabAccessibilityLabel('Προφίλ', 4, 'android')).toBe('Προφίλ');
  });

  it('a pushed screen’s back button names the tab in Greek; Leagues is plural', () => {
    expect(tabsBackTitle(undefined)).toBe('Αρχική');
    expect(tabsBackTitle('play')).toBe('Παίξε');
    expect(tabsBackTitle('leagues')).toBe('Πρωταθλήματα');
    expect(tabsBackTitle('rankings')).toBe('Κατάταξη');
  });

  it('Play’s segments', () => {
    expect(PLAY_SEGMENTS.map((s) => s.label)).toEqual(['Ομάδες', 'Αγώνες']);
  });

  it('saved searches: weekday names come from Intl and read after "Κάθε"', () => {
    expect([...WEEKDAYS]).toEqual(['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή']);
    expect(savedSearchTitle({ day: null, weekday: 6, from_local: '18:00:00', to_local: '21:00:00' })).toBe(
      'Κάθε Σάββατο · 18:00–21:00',
    );
    expect(savedSearchDetail({ minutes: 60, format: null, city: null, area: null })).toBe('60 λεπτά · Οποιαδήποτε μορφή · Οπουδήποτε');
    // FMT: the stored '5-a-side' shows as «5x5» on a Greek phone.
    expect(savedSearchDetail({ minutes: 60, format: '5-a-side', city: 'Nicosia', area: null })).toBe('60 λεπτά · 5x5 · Λευκωσία');
    expect(savedSearchDetail({ minutes: 90, format: '7-a-side', city: null, area: null })).toBe('90 λεπτά · 7x7 · Οπουδήποτε');
    expect(savedSearchErrorMessage('saved_search_unknown_place')).toBe('Δεν υπάρχει ακόμα γήπεδο του Futty εκεί. Διάλεξε άλλο μέρος.');
    expect(savedSearchErrorMessage('anything')).toBe('Η αναζήτηση δεν αποθηκεύτηκε. Δοκίμασε ξανά.');
  });

  it('saved searches: English weekday names stay word for word', async () => {
    await i18n.changeLanguage('en');
    expect([...WEEKDAYS]).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    expect(savedSearchTitle({ day: null, weekday: 4, from_local: '18:00:00', to_local: '21:00:00' })).toBe(
      'Every Thursday · 18:00–21:00',
    );
    expect(savedSearchDetail({ minutes: 60, format: '5-a-side', city: 'Nicosia', area: null })).toBe('60 min · 5-a-side · Nicosia');
    expect(savedSearchDetail({ minutes: 90, format: null, city: null, area: null })).toBe('90 min · Any format · Anywhere');
  });

  it('invite links', () => {
    expect(describeRedeem('request_sent')).toBe('Το αίτημα φιλίας στάλθηκε.');
    expect(describeRedeem('player_not_found')).toBe('Δεν μπορείς να προσθέσεις αυτό το άτομο.');
    expect(describeRedeem('something_new')).toBe('Ο σύνδεσμος δεν άνοιξε. Δοκίμασε ξανά.');
    expect(describeLinkError('own_link')).toBe('Αυτός είναι ο δικός σου σύνδεσμος πρόσκλησης.');
    expect(futtyInviteMessage('https://futty.app/i/abc')).toBe('Έλα στο Futty να κλείνουμε γήπεδα και να παίζουμε: https://futty.app/i/abc');
  });

  it('an Edge Function error with nothing to read', async () => {
    expect(await readFunctionError({})).toEqual({ message: 'Κάτι πήγε στραβά.', body: null, reason: null });
  });
});

// Retest 14 December (Part 2): every branded header draws its title with
// HeaderTitle (one line, shrinks to fit then "…", grows with the text size;
// components/navigation/header-title.test.tsx), not as native text.
it('every branded header draws its title with HeaderTitle', async () => {
  await render(withTheme(<RootNavigator />));
  const branded = [...mockScreens.values()].filter(
    (o): o is { headerStyle: object; headerTitle?: (p: { children: string }) => ReactElement<{ children: string }> } =>
      typeof o === 'object' && o !== null && 'headerStyle' in o,
  );
  expect(branded.length).toBeGreaterThan(10);
  for (const options of branded) {
    const title = options.headerTitle?.({ children: 'Διαχείριση γηπέδου' });
    expect(title?.type).toBe(HeaderTitle);
    expect(title?.props.children).toBe('Διαχείριση γηπέδου');
  }
});

describe('the root layout’s titles follow the language at render', () => {
  const title = (name: string) => (mockScreens.get(name) as { title?: string }).title;
  const tabsTitle = (screenName?: string) =>
    (mockScreens.get('(tabs)') as (a: { route: object }) => { title: string })({
      route: { key: 'tabs', name: '(tabs)', params: screenName ? { screen: screenName } : undefined },
    }).title;

  it('Greek, then English on the next render, without reloading the file', async () => {
    await i18n.changeLanguage('el');
    const view = await render(withTheme(<RootNavigator />));
    expect(title('book')).toBe('Κλείσε γήπεδο');
    expect(title('notifications')).toBe('Ειδοποιήσεις');
    expect(title('account/index')).toBe('Λογαριασμός');
    expect(title('account/settings/index')).toBe('Ρυθμίσεις');
    expect(title('account/help')).toBe('Βοήθεια');
    expect(title('venue-dashboard')).toBe('Διαχείριση γηπέδου');
    expect(tabsTitle('leagues')).toBe('Πρωταθλήματα');
    expect(tabsTitle()).toBe('Αρχική');
    // Android bug hunt 12 Dec (bug 33): the results list is «Αποτελέσματα».
    expect(title('account/activity/matches')).toBe('Αποτελέσματα');
    const all = [...mockScreens.values()].map((o) => (typeof o === 'object' && o ? (o as { title?: string }).title : undefined));
    expect(all.filter((s) => s !== undefined && !GREEK.test(s))).toEqual([]);

    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(title('book')).toBe('Book a pitch');
    expect(title('account/index')).toBe('Account');
    expect(tabsTitle('leagues')).toBe('Leagues');
    expect(title('account/activity/matches')).toBe('Results');
    await view.unmount();
  });
});

// The tab bar as the tab layout feeds it (titles and VoiceOver labels from
// lib/navigation-a11y), measured with the font's own widths as
// futty-tab-bar.test.tsx does for English.
function barProps(focused: number) {
  const names = ['index', 'community', 'rankings', 'profile'] as const;
  const routes = names.map((name) => ({ key: `${name}-key`, name, params: undefined }));
  const descriptors = Object.fromEntries(
    names.map((name) => {
      const index = VISIBLE_TABS.findIndex((tab) => tab.name === name);
      const tabTitle = VISIBLE_TABS[index].title;
      return [
        `${name}-key`,
        {
          options: {
            title: tabTitle,
            tabBarButtonTestID: `tab-${name === 'index' ? 'home' : name}`,
            tabBarAccessibilityLabel: tabAccessibilityLabel(tabTitle, index, 'ios'),
            tabBarIcon: () => <View />,
          },
        },
      ];
    }),
  );
  const state = { index: focused, routes, key: 'tabs', routeNames: routes.map((r) => r.name), type: 'tab', stale: false, history: [] };
  return {
    state,
    descriptors,
    navigation: { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() },
    insets: { top: 0, right: 0, bottom: 34, left: 0 },
  } as unknown as Parameters<typeof FuttyTabBar>[0];
}

describe('the tab bar in Greek', () => {
  const NAMES = ['Αρχική', 'Κοινότητα', 'Κατάταξη', 'Προφίλ'];

  it.each(CASES)('%s, %s: Greek names and labels, one line, never "…"', async (scheme, _label, slider, phoneScale) => {
    await i18n.changeLanguage('el');
    await show(<FuttyTabBar {...barProps(1)} />, scheme, slider, phoneScale);
    for (const name of NAMES) {
      const node = screen.getByText(name);
      expect(node.props.numberOfLines).toBe(1);
      // Shrinks a little rather than cutting (existing, listed for Panos).
      expect(node.props.ellipsizeMode).toBeUndefined();
      expect(node.props.adjustsFontSizeToFit).toBe(true);
    }
    expect(screen.getByLabelText('Κοινότητα, καρτέλα, 2 από 5').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByLabelText('Η κάρτα μου')).toBeTruthy();
    expect(screen.queryByText(ENGLISH)).toBeNull();
  });

  // Inter has Greek letters, so this is the real width; the dyslexia-friendly
  // font (Lexend) has none until decision D's theme change.
  it.each([360, 375, 393, 440])('at 100%% every Greek name fits its fifth of a %ipt-wide phone', async (width) => {
    await i18n.changeLanguage('el');
    const tooWide: string[] = [];
    for (const active of [0, 1, 2, 3]) {
      await render(withTheme(<FuttyTabBar {...barProps(active)} />));
      const bar = screen.getByTestId('tab-bar').props.style;
      const flat = (s: unknown) => Object.assign({}, ...[s].flat(Infinity).filter(Boolean)) as Record<string, number>;
      const room = (width - 2 * Number(flat(bar).paddingHorizontal ?? 0) - 2 * Number(flat(screen.getByTestId('tab-bar-row').props.style).paddingHorizontal ?? 0)) / 5;
      for (const name of NAMES) {
        const node = screen.getByText(name);
        const style = flat(node.props.style);
        const drawn = textWidth(name, String(style.fontFamily), Number(style.fontSize)) + 2 * Number(style.paddingHorizontal ?? 0);
        if (drawn > room / Number(node.props.minimumFontScale ?? 1)) tooWide.push(`${name}: ${drawn.toFixed(1)} > ${room.toFixed(1)}`);
      }
      await screen.unmount();
    }
    expect(tooWide).toEqual([]);
  });

  it('no Greek name is wider than the widest English one (Community), so 200% is no worse than today', () => {
    const family = 'Inter_600SemiBold';
    const widest = textWidth('Community', family, 11);
    expect(NAMES.filter((name) => textWidth(name, family, 11) > widest)).toEqual([]);
  });
});

describe('the header in Greek', () => {
  it.each(CASES)('%s, %s: the tab’s name, the bell and the menu', async (scheme, _label, slider, phoneScale) => {
    await i18n.changeLanguage('el');
    mockUnread.count = 3;
    await show(<AppHeader title={t('nav.tabs.community')} />, scheme, slider, phoneScale);
    expect(screen.getByText('Κοινότητα')).toBeTruthy();
    expect(screen.getByLabelText('Ειδοποιήσεις, 3 μη αναγνωσμένες')).toBeTruthy();
    expect(screen.getByLabelText('Μενού λογαριασμού')).toBeTruthy();
    expect(screen.queryByText(ENGLISH)).toBeNull();
  });

  it('one unread is singular', async () => {
    await i18n.changeLanguage('el');
    mockUnread.count = 1;
    await render(withTheme(<AppHeader title="x" />));
    expect(screen.getByLabelText('Ειδοποιήσεις, 1 μη αναγνωσμένη')).toBeTruthy();
  });
});

describe('the player card sheet in Greek', () => {
  it('the load failure turns Greek when the language changes, without reloading', async () => {
    mockCard.load = { status: 'error' };
    await render(withTheme(<MyCardSheet visible onClose={jest.fn()} onOpenProfile={jest.fn()} />));
    expect(await screen.findByText("Your card couldn't load. Try again.")).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage('el');
    });
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση της κάρτας σου. Δοκίμασε ξανά.')).toBeTruthy();
    expect(cardLoadFailed()).toBe('Δεν ήταν δυνατή η φόρτωση της κάρτας σου. Δοκίμασε ξανά.');
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
    // The backdrop sits outside the sheet's modal view, so it's read by its id.
    expect(screen.getByTestId('my-card-backdrop', { includeHiddenElements: true }).props.accessibilityLabel).toBe('Κλείσιμο κάρτας');
    expect(screen.getByLabelText('Σύρε προς τα κάτω για κλείσιμο')).toBeTruthy();
  });

  it('the card, its details and its buttons', async () => {
    await i18n.changeLanguage('el');
    mockCard.load = {
      status: 'ready',
      card: {
        username: 'andreas',
        full_name: null,
        avatar_style: 'initials',
        avatar_kit_colour: null,
        avatar_number: null,
        avatar_illustration: null,
        level: null,
        position: 'Midfielder',
        preferred_foot: 'Left',
        favourite_player: 'Ronaldo',
        member_since: null,
        teams: [],
        team_count: 0,
        show_qr: true,
      },
    };
    await render(withTheme(<MyCardSheet visible onClose={jest.fn()} onOpenProfile={jest.fn()} />));
    expect(await screen.findByText('Θέση')).toBeTruthy();
    expect(screen.getByText('Δυνατό πόδι')).toBeTruthy();
    // N4b-3b (Dimitris, 8 December): the same words as the profile, «Αγαπημένο ίνδαλμα».
    expect(screen.getByText('Αγαπημένο ίνδαλμα')).toBeTruthy();
    expect(screen.getByLabelText('Θέση, Κέντρο')).toBeTruthy();
    expect(screen.getByLabelText('Δυνατό πόδι, Αριστερό')).toBeTruthy();
    expect(screen.getByLabelText('andreas, άνοιγμα προφίλ')).toBeTruthy();
    expect(screen.getByLabelText('Ο κωδικός QR της κάρτας σου. Δες τον σε πλήρη οθόνη')).toBeTruthy();
    expect(screen.getByText('Κοινοποίηση')).toBeTruthy();
    expect(screen.getByText('Επεξεργασία')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('my-card-qr'));
    expect(screen.getByLabelText('Κωδικός QR του @andreas')).toBeTruthy();
  });

  it('the full-screen QR’s Close', async () => {
    await i18n.changeLanguage('el');
    await render(withTheme(<CardQrFullScreen username="andreas" visible onClose={jest.fn()} />));
    expect(screen.getByText('Κλείσιμο')).toBeTruthy();
  });
});
