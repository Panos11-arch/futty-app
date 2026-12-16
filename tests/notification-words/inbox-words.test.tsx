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
// The push ask has its own tests (tests/notifications/push-ask.test.tsx).
jest.mock('@/components/notifications/push-ask', () => ({ PushAsk: () => null }));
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
    creditTitle: 'Πίστωση ξανά διαθέσιμη',
    creditBody: `Μπορείς να χρησιμοποιήσεις ξανά την πίστωση 6,45${NBSP}€ στο Kato Park.`,
    declinedTitle: 'Πρόσκληση σε αγώνα',
    declinedMaria: 'Maria απέρριψε την πρόσκληση για τον αγώνα σου, Σάβ 5 Σεπ στις 20:00.',
    declinedEleni: 'Eleni απέρριψε την πρόσκληση για τον αγώνα σου, Σάβ 5 Σεπ στις 20:00.',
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
    // N4c-1e: top_up_charged has words now; N4c-1f: so has every venue staff type. gipedo_result_needed has none.
    ready(note('u1', '2026-11-30T09:52:00Z', { type: 'gipedo_result_needed', title: 'Top-up charged', body: 'Stored English.', data: { words: 'values', amount_cents: 645 } }));
    const view = await show(<NotificationsScreen />, 'light', 1, 1);
    expect(screen.getByText('Top-up charged')).toBeTruthy();
    expect(screen.getByText('Stored English.')).toBeTruthy();
    await view.unmount();
  });
});

// N4c-1e: the money notices on a Greek phone, amounts as "6,45 €", a clause
// built from the notice's own values.
it('money notices read in Greek on a Greek phone', async () => {
  await act(() => i18n.changeLanguage('el'));
  const label = { venue: 'Kato Arena', game_fullday: '2026-12-05', time: '20:00' };
  ready(
    note('m1', '2026-11-30T09:52:00Z', {
      type: 'booking_cancelled',
      title: 'Game cancelled',
      body: 'Kato Arena cancelled your game at Kato Arena on Saturday 05 Dec at 20:00. You get €10.00 back: €6.00 to your card and €4.00 to your credit at Kato Arena.',
      data: { words: 'values', bookingId: 'b1', variant: 'by_venue', outcome_clause: 'refund_card_credit',
              back_cents: 1000, card_cents: 600, credit_cents: 400, cash_cents: 0, ...label },
    }),
    note('m2', '2026-11-30T09:40:00Z', {
      type: 'gipedo_settled',
      title: 'Losers pay: you pay the pitch',
      body: '€40.00 was taken from your hold for Kato Arena on Saturday 05 Dec at 20:00.',
      data: { words: 'values', bookingId: 'b2', amountCents: 4000, variant: 'lost', mode_code: 'gipedo_pano',
              hold_clause: 'taken', amount_cents: 4000, ...label },
    }),
    note('m3', '2026-11-30T09:30:00Z', {
      type: 'top_up_charged',
      title: 'Extra charge for your game',
      body: 'We charged €1.50 for your game at Kato Arena on Saturday 05 Dec at 20:00: 8 players joined, so the pitch price was shared between them.',
      data: { words: 'values', bookingId: 'b3', amount_cents: 150, players_joined: 8, ...label },
    }),
  );
  const view = await show(<NotificationsScreen />, 'light', 1, 1);
  expect(screen.getByText('Ο αγώνας ακυρώθηκε')).toBeTruthy();
  expect(screen.getByText(
    `Το γήπεδο Kato Arena ακύρωσε τον αγώνα σου, Σάββατο 5 Δεκ στις 20:00. Παίρνεις πίσω 10,00${NBSP}€: 6,00${NBSP}€ στην κάρτα σου και 4,00${NBSP}€ στην πίστωσή σου στο Kato Arena.`,
  )).toBeTruthy();
  expect(screen.getByText('Πληρώνουν οι χαμένοι: πληρώνεις το γήπεδο')).toBeTruthy();
  expect(screen.getByText(
    `Χρεώθηκαν 40,00${NBSP}€ από τη δέσμευση στην κάρτα σου για τον αγώνα στο Kato Arena, Σάββατο 5 Δεκ στις 20:00.`,
  )).toBeTruthy();
  expect(screen.getByText(
    `Σε χρεώσαμε 1,50${NBSP}€ για τον αγώνα σου στο Kato Arena, Σάββατο 5 Δεκ στις 20:00: συμμετείχαν 8 άτομα, οπότε η τιμή του γηπέδου μοιράστηκε στους συμμετέχοντες.`,
  )).toBeTruthy();
  expect(screen.queryByText(/€10\.00/)).toBeNull();
  await view.unmount();
});

// N4c-1e2: a switch with a refund (bench, card, credit and cash) and a Losers
// pay no_opponent on a Greek phone: each clause built from the notice's values.
it('switch and no-opponent notices read in Greek on a Greek phone', async () => {
  await act(() => i18n.changeLanguage('el'));
  const label = { venue: 'Kato Arena', game_fullday: '2026-12-05', time: '20:00' };
  ready(
    note('s1', '2026-11-30T09:52:00Z', {
      type: 'booking_switched',
      title: 'Now 5 v 5',
      body: "Maria switched your game on Sat 05 Dec at 20:00 to 5 v 5 on Pitch 1. You're on the bench and pay an equal share. You get €1.50 back: €1.00 to your card and €0.50 to your credit at Kato Arena. Kato Arena hands back €1.50 in cash.",
      data: { words: 'values', bookingId: 'b1', playersPerSide: 5, creditCents: 300, removed: null, variant: 'stays_refund',
              name: 'Maria', game_padday: '2026-12-05', time: '20:00', per_side: 5, pitch_clause: 'on_pitch',
              pitch_name: 'Pitch 1', bench_clause: 'bench', outcome_clause: 'refund_card_credit_cash', back_cents: 150,
              card_cents: 100, credit_cents: 50, cash_cents: 150, venue: 'Kato Arena' },
    }),
    note('s2', '2026-11-30T09:40:00Z', {
      type: 'no_opponent',
      title: 'No opponent yet',
      body: "Nobody has taken on your game at Kato Arena on Saturday 05 Dec at 20:00. Play it as a whole pitch (your €44.50 hold is the payment), or cancel free and everyone gets their money back. If you don't choose by 6 hours before kickoff, it's cancelled free.",
      data: { words: 'values', bookingId: 'b2', variant: 'yet', play_clause: 'losers_pay_all', taken_cents: 4450,
              cutoff_minutes: 360, ...label },
    }),
  );
  const view = await show(<NotificationsScreen />, 'light', 1, 1);
  expect(screen.getByText('Τώρα 5x5')).toBeTruthy();
  expect(screen.getByText(
    `Maria άλλαξε τον αγώνα σου, Σάβ 5 Δεκ στις 20:00, σε 5x5 στο Pitch 1. Είσαι στον πάγκο και πληρώνεις ίσο μερίδιο. Παίρνεις πίσω 1,50${NBSP}€: 1,00${NBSP}€ στην κάρτα σου και 0,50${NBSP}€ στην πίστωσή σου στο Kato Arena. Το γήπεδο Kato Arena σου επιστρέφει 1,50${NBSP}€ σε μετρητά.`,
  )).toBeTruthy();
  expect(screen.getByText('Δεν υπάρχει ακόμα αντίπαλη ομάδα')).toBeTruthy();
  expect(screen.getByText(
    `Καμία ομάδα δεν έχει αναλάβει ακόμα τον αγώνα σου στο Kato Arena, Σάββατο 5 Δεκ στις 20:00. Παίξε τον σε όλο το γήπεδο (η δέσμευση 44,50${NBSP}€ στην κάρτα σου είναι η πληρωμή) ή ακύρωσέ τον δωρεάν και όλοι παίρνουν πίσω τα χρήματά τους. Αν δεν επιλέξεις έως 6 ώρες πριν από την έναρξη, ακυρώνεται δωρεάν.`,
  )).toBeTruthy();
  expect(screen.queryByText(/Now 5 v 5|€44\.50/)).toBeNull();
  await view.unmount();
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
