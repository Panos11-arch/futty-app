import './mocks';

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, type AlertButton, Linking, Modal, Share } from 'react-native';

import AccountMenuScreen from '@/app/account/index';
import PrivacySettingsScreen from '@/app/account/settings/privacy';
import SecuritySettingsScreen from '@/app/account/settings/security';
import { DocFAQ } from '@/components/doc-screen';
import HelpScreen from '@/app/account/help';
import HowFuttyWorksScreen from '@/app/account/how-it-works';
import { loadWithFile } from '@/components/ui/test-utils';

import { expectWordsRules } from '../words';

loadWithFile(Modal);

let mockProfile: Record<string, unknown>;
const mockNotificationsReload = jest.fn();
const mockSetAppLock = jest.fn();
const mockUpdateProfile = jest.fn();
const mockSignOut = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ status: 'ready', notifications: [], unreadCount: 0, reload: mockNotificationsReload }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: mockSignOut }) }));
let mockUnread = 0;
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => mockUnread }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ ...mockProfile, reload: jest.fn() }),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));
let mockLockSupported = true;
jest.mock('@/lib/app-lock', () => ({
  useAppLock: () => ({ supported: mockLockSupported, enabled: false, label: 'Face ID', setEnabled: mockSetAppLock }),
}));
jest.mock('@/lib/futty-ai', () => ({ FUTTY_AI_HREF: '/futty-ai' }));
let mockCard: unknown = { status: 'ready', card: { username: 'ann', show_qr: true } };
jest.mock('@/lib/player-card', () => ({ fetchMyPlayerCard: () => Promise.resolve(mockCard) }));
// S10A: the admin screen's row, for Futty admins only.
let mockAdmin = false;
jest.mock('@/lib/match/use-tournament', () => ({ useIsAppAdmin: () => ({ admin: mockAdmin, reload: jest.fn() }) }));
// R5c: Rate Futty shows only with a store link (app.json, Panos's own PR).
let mockStoreUrl: string | null = null;
jest.mock('expo-store-review', () => ({ storeUrl: () => mockStoreUrl }));

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-17T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Account menu (S2: the header menu opens it)', () => {
  it('lists the rows and each goes to its route', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'venue_owner', is_premium: false } };
    await render(<AccountMenuScreen />);
    for (const [testID, label, target] of [
      ['account-my-bookings', 'My bookings', '/my-bookings'],
      ['account-payments', 'Payments', '/account/payments'],
      ['account-messages', 'Messages', '/messages'],
      ['account-saved-searches', 'Saved searches', '/account/saved-searches'],
      ['account-premium', 'Go Premium', '/account/premium'],
      ['account-settings', 'Settings', '/account/settings'],
      ['account-help', 'Help', '/account/help'],
      ['account-venue-dashboard', 'Venue dashboard', '/venue-dashboard'],
      ['tab-play', 'Play', '/play'],
      // G1: Futty Games (also Home's last section).
      ['account-futty-games', 'Futty Games', '/games'],
      ['account-leaderboards', 'Leaderboards', '/match/leaderboards'],
      // S8: moved off the Profile tab (image 19).
      ['account-streak', 'Streak', '/account/activity/streak'],
      ['account-activity', 'Your activity', '/account/activity'],
      ['account-edit-profile', 'Edit profile', '/edit-profile'],
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
      await fireEvent.press(screen.getByTestId(testID));
      expect(router.push).toHaveBeenLastCalledWith(target);
    }
    // Teammates moved back to Profile (Panos, 26 November): not shown twice.
    expect(screen.queryByTestId('account-teammates')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teammates' })).toBeNull();
    await fireEvent.press(screen.getByTestId('account-log-out'));
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('shows the spec rows first, in the spec order', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'venue_owner', is_premium: false } };
    await render(<AccountMenuScreen />);
    const ids = screen.getAllByTestId(/^(account-(?!menu)|tab-play)/).map((n) => n.props.testID);
    expect(ids.slice(0, 8)).toEqual([
      'account-my-bookings',
      'account-payments',
      'account-messages',
      'account-saved-searches',
      'account-premium',
      'account-settings',
      'account-help',
      'account-venue-dashboard',
    ]);
  });

  it('shows Venue dashboard to venue staff only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-venue-dashboard')).toBeNull();
    expect(screen.queryByText('Venue dashboard')).toBeNull();
  });

  it('S10A: Tournaments (the admin screen) for Futty admins only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockAdmin = false;
    const view = await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-tournaments-admin')).toBeNull();
    await act(async () => view.unmount());
    mockAdmin = true;
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-tournaments-admin'));
    expect(router.push).toHaveBeenLastCalledWith('/admin/tournaments');
    mockAdmin = false;
  });

  it('S7b: Moderation (the founders’ queue) for Futty admins only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockAdmin = false;
    const view = await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-moderation-admin')).toBeNull();
    expect(screen.queryByText('Moderation')).toBeNull();
    await act(async () => view.unmount());
    mockAdmin = true;
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-moderation-admin'));
    expect(router.push).toHaveBeenLastCalledWith('/admin/moderation');
    mockAdmin = false;
  });

  it('hides Venue dashboard while the profile loads', async () => {
    mockProfile = { status: 'loading' };
    await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-venue-dashboard')).toBeNull();
  });

  // S13: Messages, third as in spec 15, with the unread count.
  it('Messages shows the unread count, and none at 0', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockUnread = 3;
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Messages, 3 unread' })).toBeTruthy();
    expect(screen.getByTestId('account-messages-badge', { includeHiddenElements: true })).toBeTruthy();
    mockUnread = 0;
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Messages' })).toBeTruthy();
    expect(screen.queryByTestId('account-messages-badge', { includeHiddenElements: true })).toBeNull();
  });

  it('says Manage Premium to a Premium player (from the server)', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: true } };
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Manage Premium' })).toBeTruthy();
  });

  it('moved Terms, Privacy policy and How Futty works into Help', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    await render(<AccountMenuScreen />);
    for (const label of ['Terms of use', 'Privacy policy', 'How Futty works']) expect(screen.queryByText(label)).toBeNull();
  });

  it('Share profile shares the same message', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player' } };
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await render(<AccountMenuScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Share profile' }));
    expect(share).toHaveBeenCalledWith({ message: 'Play with me on Futty — find me as @ann.' });
  });

  // S8: the same rule as Profile's Share button. A minor's card (or one
  // without a username) has no QR, so there's no Share profile row either.
  it.each([
    ['the card hides its QR (an under-18)', { status: 'ready', card: { username: 'kid', show_qr: false } }],
    ['the card fails to load', { status: 'error' }],
  ])('no Share profile when %s', async (_, card) => {
    mockCard = card;
    mockProfile = { status: 'ready', profile: { username: 'kid', role: 'player' } };
    await render(<AccountMenuScreen />);
    await act(async () => {});
    expect(screen.queryByTestId('account-share-profile')).toBeNull();
    expect(screen.getByTestId('account-edit-profile')).toBeTruthy();
    mockCard = { status: 'ready', card: { username: 'ann', show_qr: true } };
  });
});

// S20A (c): Reset invite link (reset_invite_links): every old futty.app/i link stops working.
describe('Account menu: Follow Futty and Rate Futty (R5c, spec 05 section 17)', () => {
  beforeEach(() => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockStoreUrl = null;
  });

  it('Follow Futty is at the bottom of the menu, before Log out, with Instagram and Facebook', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<AccountMenuScreen />);
    const ids = screen.getAllByTestId(/^(account-|follow-futty-|tab-play)/).map((n) => n.props.testID);
    expect(ids.slice(-3)).toEqual(['follow-futty-instagram', 'follow-futty-facebook', 'account-log-out']);
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Instagram, @app.futty' }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.instagram.com/app.futty');
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Facebook' }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.facebook.com/people/Futty-App/61596716099743/');
    openURL.mockRestore();
  });

  it('Rate Futty is hidden with no store link yet', async () => {
    await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-rate-futty')).toBeNull();
    expect(screen.queryByText('Rate Futty')).toBeNull();
  });

  it("Rate Futty opens the store's page when there is a link", async () => {
    mockStoreUrl = 'https://apps.apple.com/app/id123';
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Rate Futty' }));
    expect(openURL).toHaveBeenCalledWith('https://apps.apple.com/app/id123');
    // The last row of More, so it sits just above Follow Futty.
    const ids = screen.getAllByTestId(/^(account-|follow-futty-|tab-play)/).map((n) => n.props.testID);
    expect(ids.slice(-4)).toEqual(['account-rate-futty', 'follow-futty-instagram', 'follow-futty-facebook', 'account-log-out']);
    openURL.mockRestore();
  });
});

describe('Account menu: Reset invite link', () => {
  const mockedSupabase = jest.requireMock<{ supabase: { rpc?: unknown } }>('@/lib/supabase').supabase;
  const rpc = jest.fn();
  let alert: jest.SpyInstance;

  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mockedSupabase.rpc = rpc;
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player' } };
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alert.mockRestore();
    delete mockedSupabase.rpc;
  });

  function confirmButtons(): AlertButton[] {
    const [title, message, buttons] = alert.mock.calls[0];
    expect(title).toBe('Reset your invite link? Old links stop working.');
    expect(message).toBeUndefined();
    return buttons as AlertButton[];
  }

  it('asks with a short heading and one line, with Cancel and Reset', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    expect(screen.getByRole('button', { name: 'Reset invite link' })).toBeTruthy();
    expect(confirmButtons().map((b) => b.text)).toEqual(['Cancel', 'Reset']);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('Cancel changes nothing', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    const cancel = confirmButtons().find((b) => b.text === 'Cancel')!;
    expect(cancel.style).toBe('cancel');
    cancel.onPress?.();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('Reset calls the server, then says Invite link reset.', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    await act(async () => confirmButtons().find((b) => b.text === 'Reset')!.onPress?.());
    expect(rpc).toHaveBeenCalledWith('reset_invite_links');
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith('Invite link reset.'));
  });

  it('a failed reset says so in one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    await act(async () => confirmButtons().find((b) => b.text === 'Reset')!.onPress?.());
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith('Couldn’t reset your invite link. Try again.'));
  });
});

describe('Help (S2: Futty AI, How Futty works, Terms and Privacy live here)', () => {
  it.each([
    ['help-how-it-works', 'How Futty works', '/account/how-it-works'],
    ['help-terms', 'Terms of use', '/account/terms'],
    ['help-privacy', 'Privacy policy', '/account/privacy-policy'],
  ])('%s opens %s', async (testID, label, target) => {
    await render(<HelpScreen />);
    expect(screen.getByRole('button', { name: label })).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testID));
    expect(router.push).toHaveBeenLastCalledWith(target);
  });

  it('R5c: has the Follow Futty links', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<HelpScreen />);
    expect(screen.getByRole('header', { name: 'Follow Futty' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Instagram, @app.futty' }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.instagram.com/app.futty');
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Facebook' }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.facebook.com/people/Futty-App/61596716099743/');
    openURL.mockRestore();
  });

  it('tells you to book from Home, not the old Book tab', async () => {
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'How do I book a pitch?' }));
    expect(screen.getByText(/Tap Book a pitch on Home/)).toBeTruthy();
    expect(screen.queryByText(/Book tab/)).toBeNull();
  });

  // S23c: the explanations taken off Settings live here.
  it('a short Contact us heading, then the email', async () => {
    await render(<HelpScreen />);
    expect(screen.getByText('Contact us')).toBeTruthy();
    expect(screen.queryByText('Need help, found a bug, or have feedback?')).toBeNull();
  });

  it.each([
    ['How do I delete my account?', /stay in league tables as "Former player"/],
    ['Why can’t I turn some notifications off?', /money or a cancelled game/],
    ['How do WhatsApp reminders work?', /Reply STOP on WhatsApp/],
    ['Who sees my phone number?', /Settings > Privacy/],
  ])('%s', async (question, answer) => {
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: question }));
    expect(screen.getByText(answer)).toBeTruthy();
  });
});

describe('How Futty works (S23c: tidied, true to spec 13)', () => {
  it('names the screens the app has today and no old tabs', async () => {
    await render(<HowFuttyWorksScreen />);
    expect(screen.getByText(/Tap Book a pitch on Home/)).toBeTruthy();
    expect(screen.queryByText(/Book tab|League tab|Matchmaking|split evenly|XP tier/)).toBeNull();
  });

  it('Premium is the two spec 13 perks, with no amounts written in', async () => {
    await render(<HowFuttyWorksScreen />);
    expect(screen.getByText(/Premium players book further ahead and pay no service fee on their own spot\./)).toBeTruthy();
    expect(screen.queryByText(/€|\d+ days/)).toBeNull();
  });

  it('no longer promises the venue its full pitch price (F1, 4 December: the venue pays €0.05 per app player)', async () => {
    await render(<HowFuttyWorksScreen />);
    expect(screen.queryByText(/full pitch price/)).toBeNull();
    expect(screen.getByText(/Futty adds a service fee per player\. You see every amount before you pay\./)).toBeTruthy();
  });

  it('a score is confirmed when both captains log the same one', async () => {
    await render(<HowFuttyWorksScreen />);
    expect(screen.getByText(/Each captain logs the score/)).toBeTruthy();
  });
});

const VENUES_SEE_PHONE = 'Venues you book with see your mobile for your bookings';

describe('Privacy settings', () => {
  it('the switch saves the same field', async () => {
    mockUpdateProfile.mockResolvedValue({ error: null });
    mockProfile = { status: 'ready', profile: { id: 'me', show_phone_publicly: false } };
    await render(<PrivacySettingsScreen />);
    expect(screen.queryByText(/Off by default/)).toBeNull();
    expectWordsRules();
    await fireEvent(screen.getByLabelText('Show phone on profile'), 'valueChange', true);
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledWith('me', { show_phone_publicly: true }));
  });

  // Spec 13 "Moving bookings, refunds until kickoff and phone numbers",
  // section 1: a line, no switch.
  it('says venues you book with see your mobile, as a line with no switch', async () => {
    mockProfile = { status: 'ready', profile: { id: 'me', show_phone_publicly: false } };
    await render(<PrivacySettingsScreen />);
    expect(screen.getByTestId('privacy-venues-see-phone').props.children).toBe(VENUES_SEE_PHONE);
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.queryByLabelText(VENUES_SEE_PHONE)).toBeNull();
  });

  // Retest 14 December, item 2: the line read as the switch's caption. It
  // sits in its own small section, under a «Γήπεδα» / "Venues" heading.
  it('the venues line has its own section with a Venues heading, apart from the switch', async () => {
    mockProfile = { status: 'ready', profile: { id: 'me', show_phone_publicly: false } };
    await render(<PrivacySettingsScreen />);
    const section = screen.getByTestId('privacy-venues-section');
    expect(within(section).getByRole('header').props.children).toBe('Venues');
    expect(within(section).getByTestId('privacy-venues-see-phone')).toBeTruthy();
    expect(within(section).queryByRole('switch')).toBeNull();
    expect(within(screen.getByTestId('privacy-profile-section')).getByRole('switch')).toBeTruthy();
  });

  it('a failed save is one line, not the server message', async () => {
    mockUpdateProfile.mockResolvedValue({ error: { message: 'permission denied for table profiles' } });
    mockProfile = { status: 'ready', profile: { id: 'me', show_phone_publicly: false } };
    await render(<PrivacySettingsScreen />);
    await fireEvent(screen.getByLabelText('Show phone on profile'), 'valueChange', true);
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeTruthy();
    expect(screen.queryByText(/permission denied/)).toBeNull();
  });
});

describe('Doc FAQ', () => {
  it('opens and closes its answer', async () => {
    await render(<DocFAQ question="How do I book a pitch?">Open the Book tab.</DocFAQ>);
    expect(screen.queryByText('Open the Book tab.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'How do I book a pitch?' }));
    expect(screen.getByText('Open the Book tab.')).toBeTruthy();
  });
});

describe('Futty AI (S13A: opened from Help, on its own screens)', () => {
  it('Ask Tina opens my chats, her avatar beside it and hidden from screen readers', async () => {
    await render(<HelpScreen />);
    expect(within(screen.getByTestId('help-hero')).getByTestId('tina-avatar', { includeHiddenElements: true }).props.accessible).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Ask Tina' }));
    expect(router.push).toHaveBeenLastCalledWith('/futty-ai');
  });

  it('there is no floating Futty AI button any more', async () => {
    await render(<HelpScreen />);
    expect(screen.queryByRole('button', { name: 'Open Futty AI' })).toBeNull();
  });
});

describe('Security', () => {
  afterEach(() => {
    mockLockSupported = true;
  });

  it('no biometrics: one line saying what to do', async () => {
    mockLockSupported = false;
    await render(<SecuritySettingsScreen />);
    expect(screen.getByText(/^(Set up biometrics on this phone to use app lock\.|App lock works on iOS and Android only\.)$/)).toBeTruthy();
    expect(screen.queryByLabelText('Lock with Face ID')).toBeNull();
    expectWordsRules();
  });

  it('the app lock switch calls the same setter', async () => {
    mockSetAppLock.mockResolvedValue(undefined);
    await render(<SecuritySettingsScreen />);
    await fireEvent(screen.getByLabelText('Lock with Face ID'), 'valueChange', true);
    await waitFor(() => expect(mockSetAppLock).toHaveBeenCalledWith(true));
  });
});
