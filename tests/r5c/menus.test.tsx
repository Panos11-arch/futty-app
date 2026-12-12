// R5c part 2 (restyle only, image 23 "Account, Settings and Help"): the menu
// rows are pills with a circle in front and a circle chevron, no grouped box
// and no dividers; Settings' groups are stacks of pill rows; inside a setting
// the switches sit in pill rows and Appearance's choices are filled pills;
// Help has one night hero with its line and Ask Tina, Contact us is a
// card, and the questions are pills that open in place. Every word, row,
// order and route is today's (tests/account keeps checking those).
import '../account/mocks';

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

import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Linking } from 'react-native';

import ActivityScreen from '@/app/account/activity/index';
import HelpScreen from '@/app/account/help';
import AccountMenuScreen from '@/app/account/index';
import AccessibilityScreen from '@/app/account/settings/accessibility';
import AppearanceScreen from '@/app/account/settings/appearance';
import SettingsScreen from '@/app/account/settings/index';
import PrivacySettingsScreen from '@/app/account/settings/privacy';
import SecuritySettingsScreen from '@/app/account/settings/security';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNoSidewaysScroll, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: jest.fn() }) }));
jest.mock('@/lib/account', () => ({ deleteMyAccount: jest.fn() }));
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => 3 }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({
    status: 'ready',
    profile: { username: 'ann', role: 'venue_owner', is_premium: false, show_phone_publicly: false },
    reload: jest.fn(),
  }),
  updateProfile: jest.fn(),
}));
jest.mock('@/lib/app-lock', () => ({
  useAppLock: () => ({ supported: true, enabled: false, label: 'Face ID', setEnabled: jest.fn() }),
}));
jest.mock('@/lib/futty-ai', () => ({ FUTTY_AI_HREF: '/futty-ai' }));
jest.mock('@/lib/player-card', () => ({
  fetchMyPlayerCard: () => Promise.resolve({ status: 'ready', card: { username: 'ann', show_qr: true } }),
}));
jest.mock('@/lib/match/use-tournament', () => ({ useIsAppAdmin: () => ({ admin: false, reload: jest.fn() }) }));
jest.mock('expo-store-review', () => ({ storeUrl: () => 'https://apps.apple.com/app/id6797282773' }));
jest.mock('@/lib/use-recent-results', () => ({
  ...jest.requireActual('@/lib/use-recent-results'),
  useRecentResults: () => ({ status: 'ready', results: [], reload: jest.fn() }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));

let openURL: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => openURL.mockRestore());

// The circles are hidden from screen readers (the row says it all), so the
// queries include hidden elements.
const byId = (testID: string) => screen.getByTestId(testID, { includeHiddenElements: true });
const bg = (testID: string) => flatStyle(byId(testID)).backgroundColor;
const corner = (testID: string) => flatStyle(byId(testID)).borderRadius;

describe('Account (image 23)', () => {
  it('each row is its own pill, with no grouped box and no dividers', async () => {
    await show(<AccountMenuScreen />, 'light', 1, 1);
    for (const id of ['account-my-bookings', 'tab-play', 'account-rate-futty', 'account-log-out']) {
      expect(corner(id)).toBe(radius.pill);
      expect(bg(id)).toBe(palette('light').surface);
    }
    expect(screen.queryAllByTestId('menu-divider')).toHaveLength(0);
    expect(screen.queryAllByTestId('menu-section-card')).toHaveLength(0);
  });

  it.each(['light', 'dark'] as const)('%s: the circles in front follow image 23', async (scheme) => {
    await show(<AccountMenuScreen />, scheme, 1, 1);
    const p = palette(scheme);
    // Re-check 12 December, bug 33: Play and Futty Games use the same night
    // circles as the rows above, not grey ones.
    for (const id of ['account-my-bookings', 'account-payments', 'account-messages', 'account-settings', 'account-help', 'tab-play', 'account-futty-games'])
      expect(bg(`${id}-circle`)).toBe(p.night);
    expect(bg('account-venue-dashboard-circle')).toBe(p.night);
    expect(bg('account-premium-circle')).toBe(p.greenSoft);
    for (const id of ['account-streak', 'account-rate-futty'])
      expect(bg(`${id}-circle`)).toBe(p.fill);
    expect(bg('account-log-out-circle')).toBe(p.dangerLight);
    expect(corner('account-my-bookings-chevron')).toBe(radius.pill);
  });

  it('keeps the Messages count, routes and Log out in the danger tone', async () => {
    await show(<AccountMenuScreen />, 'light', 1, 1);
    expect(byId('account-messages-badge')).toBeTruthy();
    expect(screen.getByText('3', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('account-help'));
    expect(router.push).toHaveBeenCalledWith('/account/help');
    expect(flatStyle(screen.getByText('Log out')).color).toBe(palette('light').danger);
    expect(screen.queryByTestId('account-log-out-chevron', { includeHiddenElements: true })).toBeNull();
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<AccountMenuScreen />, scheme, slider, phone);
    for (const label of ['My bookings', 'Saved searches', 'Your activity', 'Reset invite link', 'Rate Futty', 'Log out'])
      expectNotCut(label);
    expectNoSidewaysScroll();
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<AccountMenuScreen />, scheme, key);
    for (const label of ['My bookings', 'Leaderboards', 'Log out']) expectFollows(label, key);
  });
});

describe('Settings (image 23)', () => {
  it.each(['light', 'dark'] as const)('%s: pill rows with night circles; Delete account in the danger tone', async (scheme) => {
    await show(<SettingsScreen />, scheme, 1, 1);
    const p = palette(scheme);
    for (const id of ['settings-privacy', 'settings-notifications', 'settings-security', 'settings-appearance', 'settings-accessibility']) {
      expect(corner(id)).toBe(radius.pill);
      expect(bg(`${id}-circle`)).toBe(p.night);
    }
    expect(bg('settings-delete-account-circle')).toBe(p.dangerLight);
  });

  it('Appearance: the choices are pills, the picked one filled, still one radio group', async () => {
    await show(<AppearanceScreen />, 'light', 1, 1);
    const light = screen.getByTestId('appearance-light');
    expect(light.props.accessibilityRole).toBe('radio');
    expect(light.props.accessibilityState).toMatchObject({ checked: true });
    expect(flatStyle(light).borderRadius).toBe(radius.pill);
    expect(flatStyle(light).backgroundColor).toBe(palette('light').selectedFill);
    expect(byId('appearance-light-check')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('appearance-dark')).backgroundColor).toBe(palette('light').surface);
    expect(screen.queryByTestId('appearance-dark-check', { includeHiddenElements: true })).toBeNull();
    await fireEvent.press(screen.getByTestId('appearance-dark'));
    expect(screen.getByTestId('appearance-dark').props.accessibilityState).toMatchObject({ checked: true });
  });

  it('Accessibility, Privacy and Security: switches sit in pill rows', async () => {
    await show(<AccessibilityScreen />, 'light', 1, 1);
    expect(corner('accessibility-dyslexia')).toBe(radius.pill);
    await screen.unmount();
    await show(<PrivacySettingsScreen />, 'light', 1, 1);
    expect(corner('privacy-show-phone')).toBe(radius.pill);
    const sw = screen.getByLabelText('Show phone on profile');
    expect(sw.props.onTintColor ?? sw.props.trackColor?.true).toBe(palette('light').green);
    await screen.unmount();
    await show(<SecuritySettingsScreen />, 'light', 1, 1);
    expect(corner('security-app-lock')).toBe(radius.pill);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<SettingsScreen />, scheme, slider, phone);
    for (const label of ['Privacy', 'Notifications', 'Appearance', 'Accessibility', 'Delete account']) expectNotCut(label);
    expectNoSidewaysScroll();
    await screen.unmount();
    await show(<AppearanceScreen />, scheme, slider, phone);
    for (const label of ['System', 'Light', 'Dark']) expectNotCut(label);
    await screen.unmount();
    await show(<AccessibilityScreen />, scheme, slider, phone);
    for (const label of ['Dyslexia-friendly font', 'Colour-blind friendly']) expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<SettingsScreen />, scheme, key);
    for (const label of ['Privacy', 'Delete account']) expectFollows(label, key);
    await screen.unmount();
    await showWith(<AppearanceScreen />, scheme, key);
    expectFollows('System', key);
    await screen.unmount();
    await showWith(<AccessibilityScreen />, scheme, key);
    expectFollows('Bold text', key);
  });
});

describe('Help (image 23)', () => {
  it.each(['light', 'dark'] as const)('%s: one night hero holds the line and Ask Tina', async (scheme) => {
    await show(<HelpScreen />, scheme, 1, 1);
    const p = palette(scheme);
    expect(corner('help-hero')).toBe(radius.hero);
    expect(bg('help-hero')).toBe(p.night);
    expect(screen.getByText('Book pitches, fill games and play leagues in Cyprus.')).toBeTruthy();
    expect(corner('help-futty-ai')).toBe(radius.pill);
    expect(bg('help-futty-ai')).toBe(p.green);
    await fireEvent.press(screen.getByTestId('help-futty-ai'));
    expect(router.push).toHaveBeenCalledWith('/futty-ai');
    for (const id of ['help-how-it-works', 'help-terms', 'help-guidelines', 'help-child-safety', 'help-privacy']) {
      expect(corner(id)).toBe(radius.pill);
      expect(bg(`${id}-circle`)).toBe(p.fill);
    }
  });

  it('Contact us is a card with the email as a small pill; it still opens the email', async () => {
    await show(<HelpScreen />, 'light', 1, 1);
    expect(corner('help-contact')).toBe(radius.card);
    const email = screen.getByRole('button', { name: 'support@futty.app' });
    expect(flatStyle(email).borderRadius).toBe(radius.pill);
    await fireEvent.press(email);
    expect(openURL).toHaveBeenCalledWith('mailto:support@futty.app?subject=Futty%20Support');
  });

  it('a question is a pill that opens in place, as today', async () => {
    await show(<HelpScreen />, 'light', 1, 1);
    const q = screen.getByRole('button', { name: /^How do I book a pitch\?/ });
    expect(flatStyle(q).borderRadius).toBe(radius.pill);
    expect(flatStyle(q).borderWidth ?? 0).toBe(0);
    await fireEvent.press(q);
    expect(screen.getByText(/Tap Book a pitch on Home/)).toBeTruthy();
    expect(flatStyle(screen.getByRole('button', { name: /^How do I book a pitch\?/ })).borderRadius).toBe(radius.card);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<HelpScreen />, scheme, slider, phone);
    for (const label of ['Ask Tina', 'Community guidelines', 'support@futty.app', 'How do I book a pitch?']) expectNotCut(label);
    expectNoSidewaysScroll();
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<HelpScreen />, scheme, key);
    for (const label of ['Ask Tina', 'Privacy policy', 'Contact us']) expectFollows(label, key);
  });
});

describe('Your activity: Matches and Teams (image 25)', () => {
  it.each(['light', 'dark'] as const)('%s: pill rows with night circles', async (scheme) => {
    await show(<ActivityScreen />, scheme, 1, 1);
    for (const id of ['activity-matches', 'activity-teams']) {
      expect(corner(id)).toBe(radius.pill);
      expect(bg(`${id}-circle`)).toBe(palette(scheme).night);
    }
    await fireEvent.press(screen.getByTestId('activity-teams'));
    expect(router.push).toHaveBeenCalledWith('/account/activity/teams');
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<ActivityScreen />, scheme, slider, phone);
    for (const label of ['Recent results', 'Matches', 'Teams']) expectNotCut(label);
    expectNoSidewaysScroll();
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<ActivityScreen />, scheme, key);
    for (const label of ['Matches', 'Teams']) expectFollows(label, key);
  });
});
