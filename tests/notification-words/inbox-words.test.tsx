// N4c-1a: the inbox shows a converted notification ("words": "values") in
// the app's language, built from its values, in a single row, a grouped card
// and their screen-reader labels; an old-style one shows its stored text.
// Light and dark, at 100% and 200%. (The inbox keeps its one-line title and
// two-line body, as before N4c-1a.)
import '../account/mocks';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Modal } from 'react-native';

import NotificationsScreen from '@/app/notifications';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

loadWithFile(Modal, Image);

let mockNotifications: Record<string, unknown>;

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ ...mockNotifications, reload: jest.fn() }),
}));
jest.mock('@/lib/use-notification-discs', () => ({
  useNotificationDiscs: () => ({ players: {}, teams: {}, loading: false }),
}));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  markNotificationRead: jest.fn(() => Promise.resolve({ error: null })),
  markAllNotificationsRead: jest.fn(() => Promise.resolve({ error: null })),
}));
jest.mock('@/lib/invites', () => ({
  answerInvite: jest.fn(() => Promise.resolve({ error: null })),
  inviteStatuses: () => Promise.resolve(new Map()),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'loading', reload: jest.fn() }) }));

const NBSP = String.fromCharCode(0xa0);
const note = (id: string, created_at: string, over: Record<string, unknown> = {}) => ({
  id,
  type: 'credit_released',
  title: 'Credit released',
  body: 'Your €6.45 credit at Kato Park can be used again.',
  data: { words: 'values', amount_cents: 645, venue: 'Kato Park' },
  read_at: null,
  created_at,
  ...over,
});
const declined = (id: string, created_at: string, name: string) =>
  note(id, created_at, {
    type: 'booking_invite_declined',
    title: 'Game invite',
    body: `${name} declined your game invite for Sat 5 Sep at 20:00.`,
    data: { words: 'values', inviteId: `i-${id}`, name, day: '2026-09-05', time: '20:00' },
  });
const ready = (...notifications: ReturnType<typeof note>[]) => {
  mockNotifications = { status: 'ready', notifications };
};

const WORDS = {
  en: {
    creditTitle: 'Credit released',
    creditBody: 'Your €6.45 credit at Kato Park can be used again.',
    declinedTitle: 'Game invite',
    declinedMaria: 'Maria declined your game invite for Sat 5 Sep at 20:00.',
    declinedEleni: 'Eleni declined your game invite for Sat 5 Sep at 20:00.',
    unread: 'Unread. ',
  },
  el: {
    creditTitle: 'Η πίστωση είναι ξανά διαθέσιμη',
    creditBody: `Η πίστωσή σου 6,45${NBSP}€ στο Kato Park μπορεί να χρησιμοποιηθεί ξανά.`,
    declinedTitle: 'Πρόσκληση σε αγώνα',
    declinedMaria: 'Maria απέρριψε την πρόσκλησή σου για τον αγώνα Σάβ 5 Σεπ στις 20:00.',
    declinedEleni: 'Eleni απέρριψε την πρόσκλησή σου για τον αγώνα Σάβ 5 Σεπ στις 20:00.',
    unread: 'Μη αναγνωσμένη. ',
  },
};

// 12:00 in Cyprus on Monday 30 November 2026.
beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe.each(['en', 'el'] as const)('%s', (language) => {
  const w = WORDS[language];
  beforeEach(async () => {
    await act(() => i18n.changeLanguage(language));
  });

  describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
    it('a single row: title, body and its label built from the values', async () => {
      ready(note('c1', '2026-11-30T09:52:00Z'));
      const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
      expect(screen.getByText(w.creditTitle)).toBeTruthy();
      expect(screen.getByText(w.creditBody)).toBeTruthy();
      expect(screen.getByRole('button', { name: `${w.unread}${w.creditTitle}. ${w.creditBody}` })).toBeTruthy();
      await view.unmount();
    });

    it('a grouped card: the newest one\'s words, closed and open, and every label', async () => {
      ready(declined('d1', '2026-11-30T09:52:00Z', 'Maria'), declined('d2', '2026-11-30T09:50:00Z', 'Eleni'));
      const view = await show(<NotificationsScreen />, scheme, slider, phoneScale);
      expect(screen.getByText(w.declinedTitle)).toBeTruthy();
      expect(screen.getByText(w.declinedMaria)).toBeTruthy();
      const head = screen.getByTestId('notifications-group-open-today-booking-invite-declined');
      expect(head.props.accessibilityLabel).toContain(`${w.declinedTitle}. ${w.declinedMaria}`);
      await fireEvent.press(screen.getByTestId('notifications-group-toggle-today-booking-invite-declined'));
      expect(screen.getByText(w.declinedEleni)).toBeTruthy();
      expect(screen.getByRole('button', { name: `${w.unread}${w.declinedTitle}. ${w.declinedEleni}` })).toBeTruthy();
      await view.unmount();
    });
  });

  it('an old-style notification shows its stored text', async () => {
    ready(note('o1', '2026-11-30T09:52:00Z', { type: 'match_score_rejected', title: 'Stored title', body: 'Stored body.', data: {} }));
    const view = await show(<NotificationsScreen />, 'light', 1, 1);
    expect(screen.getByText('Stored title')).toBeTruthy();
    expect(screen.getByText('Stored body.')).toBeTruthy();
    await view.unmount();
  });

  it('a converted notification with no words for its type shows its stored English', async () => {
    ready(note('u1', '2026-11-30T09:52:00Z', { type: 'team_captain', title: "You're captain", body: "You're now captain of Bibs.", data: { words: 'values', team: 'Bibs' } }));
    const view = await show(<NotificationsScreen />, 'light', 1, 1);
    expect(screen.getByText("You're captain")).toBeTruthy();
    expect(screen.getByText("You're now captain of Bibs.")).toBeTruthy();
    await view.unmount();
  });
});

it('switches language live, with no reload', async () => {
  ready(note('c1', '2026-11-30T09:52:00Z'));
  const view = await show(<NotificationsScreen />, 'light', 1, 1);
  expect(screen.getByText(WORDS.en.creditBody)).toBeTruthy();
  await act(() => i18n.changeLanguage('el'));
  expect(screen.getByText(WORDS.el.creditBody)).toBeTruthy();
  expect(screen.queryByText(WORDS.en.creditBody)).toBeNull();
  await view.unmount();
});
