// N4b-2: the Notifications inbox on a Greek phone. The four groups (Today,
// Last 7 days, Last 30 days, Earlier: the real buckets, compared by id, never
// by word), the empty and error states, a grouped card, invites and the short
// times, light and dark, at 100% and 200%. Each notification's own title and
// body are the server's English until N4c; nothing else is English. The
// testIDs stay exactly as they were. English is pinned by
// tests/notifications/notifications-screen.test.tsx.
import '../account/mocks';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Modal } from 'react-native';

import NotificationsScreen from '@/app/notifications';
import { flatStyle, loadWithFile } from '@/components/ui/test-utils';
import { paletteFor } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

import { englishLeft } from './english-left';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

loadWithFile(Modal, Image);

let mockNotifications: Record<string, unknown>;
let mockInviteStatuses = new Map<string, string>();
let mockDiscs: { players: Record<string, unknown>; teams: Record<string, unknown>; loading: boolean };
const mockReload = jest.fn();
const mockMarkAll = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The push ask has its own tests (tests/notifications/push-ask.test.tsx).
jest.mock('@/components/notifications/push-ask', () => ({ PushAsk: () => null }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ ...mockNotifications, reload: mockReload }),
}));
jest.mock('@/lib/use-notification-discs', () => ({ useNotificationDiscs: () => mockDiscs }));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  markNotificationRead: jest.fn(() => Promise.resolve({ error: null })),
  markAllNotificationsRead: (...args: unknown[]) => mockMarkAll(...args),
}));
jest.mock('@/lib/invites', () => ({
  answerInvite: jest.fn(() => Promise.resolve({ error: null })),
  inviteStatuses: () => Promise.resolve(mockInviteStatuses),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'loading', reload: jest.fn() }) }));

const note = (id: string, created_at: string, over: Record<string, unknown> = {}) => ({
  id,
  type: 'booking_cancelled',
  title: `Title ${id}`,
  body: `Body ${id}`,
  data: {},
  read_at: null,
  created_at,
  ...over,
});
const ready = (...notifications: ReturnType<typeof note>[]) => {
  mockNotifications = { status: 'ready', notifications };
};
/** The server's words (N4c), taken out before looking for English. */
const serverText = (...ids: string[]) => ids.flatMap((id) => [`Title ${id}`, `Body ${id}`]);

// 12:00 in Cyprus on Monday 30 November 2026.
beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());

beforeEach(async () => {
  jest.clearAllMocks();
  mockInviteStatuses = new Map();
  mockDiscs = { players: {}, teams: {}, loading: false };
  mockMarkAll.mockResolvedValue({ error: null });
  await act(() => i18n.changeLanguage('el'));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  const palette = paletteFor(scheme);

  it('the four groups in Greek, Today filled, testIDs unchanged, short times in Greek', async () => {
    ready(
      // One type each, so each row shows its own time. (The list renders
      // its first rows only, so 5 hours is checked on its own below.)
      note('t', '2026-11-30T09:52:00Z'), // 8 minutes ago
      note('w', '2026-11-27T09:00:00Z', { type: 'debt_settled' }), // 3 days ago
      note('m', '2026-11-10T09:00:00Z', { type: 'streak_badge' }), // 20 days ago: 2 weeks
      note('e', '2026-10-01T09:00:00Z', { type: 'premium_ended' }),
    );
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    for (const [id, title] of [
      ['today', 'Σήμερα'],
      ['last-7-days', 'Τελευταίες 7 μέρες'],
      ['last-30-days', 'Τελευταίες 30 μέρες'],
      ['earlier', 'Παλαιότερα'],
    ]) {
      expect(screen.getByTestId(`notifications-section-${id}`)).toBeTruthy();
      expect(screen.getByText(title)).toBeTruthy();
      expectNotCut(title);
    }
    expect(flatStyle(screen.getByText('Σήμερα')).color).toBe(palette.onSelected);
    expect(flatStyle(screen.getByText('Παλαιότερα')).color).toBe(palette.muted);
    for (const time of ['8λ', '3ημ', '2εβδ']) expect(screen.getByText(time)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Μη αναγνωσμένη. Title t. Body t' })).toBeTruthy();
    expect(englishLeft(serverText('t', 'w', 'm', 'e'))).toEqual([]);
    await view.unmount();
  });

  it('hours and now, read, in Greek', async () => {
    ready(note('n', '2026-11-30T09:59:40Z', { read_at: '2026-11-30T09:59:50Z' }), note('h', '2026-11-30T05:00:00Z', { type: 'booking_slot' }));
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('τώρα')).toBeTruthy();
    expect(screen.getByText('5ώ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Title n. Body n' })).toBeTruthy();
    expect(englishLeft(serverText('n', 'h'))).toEqual([]);
    await view.unmount();
  });

  it('empty: one Greek line and Open settings in Greek', async () => {
    ready();
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν έχεις ειδοποιήσεις ακόμα')).toBeTruthy();
    expectNotCut('Δεν έχεις ειδοποιήσεις ακόμα');
    await fireEvent.press(screen.getByRole('button', { name: 'Άνοιξε ρυθμίσεις' }));
    expect(router.push).toHaveBeenCalledWith('/account/settings/notifications');
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('error: the Greek line and Try again', async () => {
    mockNotifications = { status: 'error', message: 'offline' };
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των ειδοποιήσεων.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Δοκίμασε ξανά' }));
    expect(mockReload).toHaveBeenCalled();
    expect(englishLeft()).toEqual([]);
    await view.unmount();
  });

  it('a grouped card: counts as Greek plurals, Show all / Show less, Mark all read', async () => {
    ready(
      note('n1', '2026-11-30T09:52:00Z', { type: 'no_opponent', data: { bookingId: 'b1' } }),
      note('n2', '2026-11-30T09:50:00Z', { type: 'no_opponent', data: { bookingId: 'b2' } }),
      note('n3', '2026-11-30T09:48:00Z', { type: 'no_opponent', data: { bookingId: 'b1' }, read_at: '2026-11-30T09:49:00Z' }),
    );
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('2 αγώνες · 3 ενημερώσεις')).toBeTruthy();
    expect(screen.getByText('Δες όλες')).toBeTruthy();
    const toggle = screen.getByTestId('notifications-group-toggle-today-no-opponent');
    // An always-sent type's name, which VoiceOver reads (inbox.types).
    expect(toggle.props.accessibilityLabel).toBe('Δες όλες, Χωρίς αντίπαλο');
    await fireEvent.press(toggle);
    expect(screen.getByText('3 ενημερώσεις για 2 αγώνες')).toBeTruthy();
    expect(screen.getByText('Δες λιγότερες')).toBeTruthy();
    expect(screen.getByText('Όλες αναγνωσμένες')).toBeTruthy();
    expect(englishLeft(serverText('n1', 'n2', 'n3'))).toEqual([]);
    mockMarkAll.mockResolvedValueOnce({ error: { message: 'offline' } });
    await fireEvent.press(screen.getByTestId('notifications-group-mark-read-today-no-opponent'));
    expect(screen.getByText('Δεν σημειώθηκαν ως αναγνωσμένες. Δοκίμασε ξανά.')).toBeTruthy();
    await view.unmount();
  });

  it('one of each: the Greek singular forms', async () => {
    ready(
      note('a', '2026-11-30T09:52:00Z', { type: 'no_opponent', data: { bookingId: 'b1' }, read_at: '2026-11-30T09:53:00Z' }),
      note('b', '2026-11-30T09:50:00Z', { type: 'no_opponent', data: {}, read_at: '2026-11-30T09:53:00Z' }),
    );
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('1 αγώνας · 2 ενημερώσεις')).toBeTruthy();
    const label = screen.getByTestId('notifications-group-open-today-no-opponent').props.accessibilityLabel as string;
    expect(label).toContain('2 ενημερώσεις, αναγνωσμένη. Title a. Body a');
    await view.unmount();
  });

  it('invites: Greek buttons, the answered words, and the discs’ labels', async () => {
    mockInviteStatuses = new Map([['i2', 'lapsed']]);
    mockDiscs = { players: { p1: { name: 'Eleni', kit: null } }, teams: {}, loading: false };
    ready(
      note('i1', '2026-11-30T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'i1', cashOk: true, profileId: 'p1' } }),
      note('i2', '2026-11-30T08:00:00Z', { type: 'team_invite', data: { inviteId: 'i2' } }),
    );
    mockInviteStatuses.set('i1', 'pending');
    const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
    await act(async () => {});
    for (const word of ['Πληρωμή με κάρτα', 'Πληρωμή με μετρητά', 'Απόρριψη', 'Έληξε η προθεσμία']) {
      expect(screen.getByText(word)).toBeTruthy();
      expectNotCut(word);
    }
    expect(screen.getByRole('button', { name: 'Άνοιγμα Eleni' })).toBeTruthy();
    expect(englishLeft([...serverText('i1', 'i2'), 'Eleni'])).toEqual([]);
    await view.unmount();
  });
});

it('a live switch to English and back regroups the titles (no frozen words)', async () => {
  ready(note('t', '2026-11-30T09:52:00Z'));
  const view = await show(<NotificationsScreen />, 'light', 1, 1);
  expect(screen.getByText('Σήμερα')).toBeTruthy();
  await act(() => i18n.changeLanguage('en'));
  expect(screen.getByText('Today')).toBeTruthy();
  expect(screen.getByText('8m')).toBeTruthy();
  expect(screen.getByTestId('notifications-section-today')).toBeTruthy();
  await act(() => i18n.changeLanguage('el'));
  expect(screen.getByText('Σήμερα')).toBeTruthy();
  await view.unmount();
});

it('an always-sent type is named in Greek on a Greek phone and exactly as before in English', async () => {
  const { notificationLabel } = jest.requireActual<typeof import('@/lib/notifications')>('@/lib/notifications');
  expect(notificationLabel('gipedo_no_opponent')).toBe('Πληρώνουν οι χαμένοι: χωρίς αντίπαλο');
  await act(() => i18n.changeLanguage('en'));
  expect(notificationLabel('gipedo_no_opponent')).toBe('Gipedo no opponent');
  expect(notificationLabel('no_opponent')).toBe('No opponent');
  // A type the server adds later is still built from its id.
  expect(notificationLabel('brand_new_thing')).toBe('Brand new thing');
});
