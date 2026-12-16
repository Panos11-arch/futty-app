// N4b-4b: the booking screen and what it opens, on a Greek phone: the
// booking detail (hero, roster, sides, invite, Fill the game, exits, the
// cancel sheet with its quote, a cancelled booking, an error), My bookings
// (error, empty, a booking), the posts' actions and Your games, inviting
// friends and teams, asking the venue for players, the Need players /
// opposition panel, side B's invite, leaving a Losers pay game, Gipedo Pano
// and the no-opponent choice. The Greek words are there, no English is left
// but the fixtures' names (user data) and brand names, and nothing that
// matters is cut, at 100% and 200% (the app's slider and the phone's text
// size), light and dark. English is pinned word for word by each
// component's own tests in components/booking.
import { fireEvent, screen } from '@testing-library/react-native';
import { Modal, Text } from 'react-native';

import { BookingDetailView, type BookingDetailViewProps } from '@/components/booking/booking-detail-view';
import { GipedoPanel } from '@/components/booking/gipedo-panel';
import { InviteMany } from '@/components/booking/invite-many';
import { LosersPayLeaveView } from '@/components/booking/losers-pay-leave-view';
import { MyBookingsView, type MyBookingsViewProps } from '@/components/booking/my-bookings-view';
import { NextBookingCard } from '@/components/booking/next-game-card';
import { NoOpponentPanel } from '@/components/booking/no-opponent-panel';
import { OppositionInviteView } from '@/components/booking/opposition-invite-view';
import { PostActions } from '@/components/booking/post-actions';
import { PublishGames } from '@/components/booking/publish-games';
import { RequestPlayerSheet } from '@/components/booking/request-player-sheet';
import { SquadNeedPanel } from '@/components/booking/squad-need';
import { loadWithFile } from '@/components/ui/test-utils';
import type { BookingDetailData } from '@/lib/booking-detail';
import { bookerDetail, wholeTeamQuote } from '@/lib/booking-detail.fixtures';
import type { OppositionInvite } from '@/lib/booking-opposition';
import { v2Fixture } from '@/lib/booking-opposition.fixtures';
import type { BookingPostQuote, PublishableBooking } from '@/lib/booking-posts';
import type { GipedoDetail } from '@/lib/booking-search';
import { i18n } from '@/lib/i18n';
import { primeRules } from '@/lib/rules.fixtures';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, BookingDetailView);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
// The next-game card reads its roster (booking_detail); nothing else here
// reads the server, which refuses the rest.
const mockRoster = [
  { share_id: 's1', profile_id: 'p1', is_me: true, is_booker: true, name: 'Dimitris', username: null, state: 'in_app', amount_cents: null, cash_cents: null },
  { share_id: 's2', profile_id: 'p2', is_me: false, is_booker: false, name: 'Maria', username: null, state: 'unpaid', amount_cents: null, cash_cents: null },
];
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (fn: string) =>
      Promise.resolve(fn === 'booking_detail' ? { data: { roster: mockRoster }, error: null } : { data: null, error: { message: 'refused' } }),
  },
}));
jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'p1' } }) }));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ teams: [], loading: false }) }));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;
const now = new Date('2026-11-16T08:00:00Z');

/** User data and brand names a Greek screen may show in Latin letters. */
const NAMES = [
  'Nuevo Campo',
  'Kamares Sports Centre',
  'Alpha Arena',
  'Limassol',
  'Pitch 2',
  'Dimitris',
  'Andreas',
  'Maria',
  'Nikos',
  'Bambos',
  'Lions',
  'Eleni',
  'Futty',
  // The test's own stand-in for the Need players panel.
  'Squad',
];

const expectGreek = (...words: string[]) => {
  for (const word of words) expect(screen.getAllByText(word).length).toBeGreaterThan(0);
};

function detailProps(detail: BookingDetailData, over: Partial<BookingDetailViewProps> = {}): BookingDetailViewProps {
  return {
    state: { status: 'ready', data: detail },
    onRetry: jest.fn(),
    onRefresh: jest.fn(),
    onQuote: jest.fn(async () => ({ quote: wholeTeamQuote() })),
    onConfirmCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    onInvite: jest.fn(async () => null),
    onShare: jest.fn(),
    onAddToCalendar: jest.fn(),
    inCalendar: false,
    onDirections: jest.fn(),
    onPayShare: jest.fn(),
    notice: null,
    squadNeed: <Text>Squad</Text>,
    onFindOpponent: jest.fn(),
    onInviteOpposition: jest.fn(),
    onBrowseTeams: jest.fn(),
    now,
    ...over,
  };
}

/** A half pitch, side A's captain, the opposition still open. */
const halfDetail = () =>
  bookerDetail({ v2: v2Fixture({ opposition: { found: false, open: true, invited: 0 } }) });

const myBookings = (over: Partial<MyBookingsViewProps['bookings']>): MyBookingsViewProps => ({
  bookings: { status: 'ready', bookings: [], reload: jest.fn(), ...over } as unknown as MyBookingsViewProps['bookings'],
  venues: [{ id: 'v1', name: 'Alpha Arena', city: 'Limassol' }],
  linkedBooking: null,
  onOpen: jest.fn(),
  onBook: jest.fn(),
});

const postQuote: BookingPostQuote = {
  post_id: 'p1',
  kind: 'opposition',
  side: 'a',
  mine: false,
  open: true,
  closes_at: '2026-11-17T18:00:00Z',
  join_cents: null,
  join_pitch_cents: null,
  join_fee_cents: null,
  pay_all_cents: 2275,
  each_pays_cents: 480,
  guarantee_cents: 2000,
};

const game: PublishableBooking = {
  booking_id: 'b1',
  venue_name: 'Alpha Arena',
  booking_day: '2026-11-17',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format: '5-a-side',
  pitch_label: null,
  kind: 'whole',
  side: null,
  open_spots: 3,
  players_post_id: null,
  opposition_post_id: null,
  can_publish_players: true,
  can_publish_opposition: false,
};

const invite: OppositionInvite = {
  invite_id: 'i1',
  booking_id: 'b1',
  team_id: null,
  venue_name: 'Kamares Sports Centre',
  booking_day: '2026-11-26',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format: '5-a-side',
  pitch_label: 'Pitch 2',
  side_pitch_cents: 2000,
  side_players: 5,
  pay_all_cents: 2275,
  each_pays_cents: 480,
  guarantee_cents: 2000,
  found: false,
  losers_pay: true,
  losers_pay_all_cents: 4550,
  losers_each_pays_cents: 960,
  losers_spot_cents: 960,
} as OppositionInvite;

const gipedo = {
  my_side: 'a',
  team: { id: 't1', name: 'Lions' },
  opponent: { state: 'none', team: null },
  pull_out: { kind: 'fee', cents: 500, fee_per_player_cents: 100 },
  choice_due: true,
  play_normal_cents: 3000,
  settlement: null,
} as unknown as GipedoDetail;

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  primeRules();
});
afterAll(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe.each(CASES)('The booking detail in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('a half-pitch booking for its captain: hero, sides, roster, invite, Fill the game and exits', async () => {
    await show(<BookingDetailView {...detailProps(halfDetail())} />, scheme, slider, phoneScale);
    // The quick actions are circles with VoiceOver labels.
    for (const label of ['Κοινοποίηση', 'Προσθήκη στο ημερολόγιο', 'Οδηγίες']) expect(screen.getByLabelText(label)).toBeTruthy();
    expectGreek(
      'Ομάδες',
      'Ποιοι παίζουν',
      'Ομάδα A',
      'Κάλεσε άτομο',
      'Συμπλήρωσε τον αγώνα',
      'Βρες αντίπαλη ομάδα',
      'Κάλεσε αντίπαλη ομάδα',
      'Ομάδες για αγώνα',
      'Ακύρωση ομάδας',
    );
    expect(screen.getByText('5x5 · 6x6')).toBeTruthy();
    expect(screen.getByText('4 από 12 θέσεις πιασμένες')).toBeTruthy();
    expect(screen.getByText('Ομάδα A · Andreas')).toBeTruthy();
    expect(screen.getByText('Έκανε την κράτηση · Πληρώθηκε στην εφαρμογή')).toBeTruthy();
    expectNotCut('Ομάδα A · Andreas');
    expectNotCut(eur('5,80'));
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('the cancel sheet with the server’s quote', async () => {
    await show(<BookingDetailView {...detailProps(bookerDetail())} />, scheme, slider, phoneScale);
    // Bug hunt 1a, bug 9: the booker's own whole-pitch booking is "Cancel booking".
    expectGreek('Ακύρωση θέσης', 'Ακύρωση κράτησης');
    await fireEvent.press(screen.getByTestId('booking-detail-cancel-whole-team'));
    expect(await screen.findByText('Ακύρωση της κράτησης;')).toBeTruthy();
    expectGreek('Να μείνει η κράτηση', 'Η κράτηση ακυρώνεται και το γήπεδο ελευθερώνεται.');
    expect(screen.getByText(/^Η ακύρωση για όλη την ομάδα κοστίζει 6,00/)).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('a cancelled booking, and one that could not load', async () => {
    const cancelled = bookerDetail();
    await show(
      <BookingDetailView {...detailProps({ ...cancelled, booking: { ...cancelled.booking, status: 'cancelled' } })} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Η κράτηση ακυρώθηκε.');
    expect(englishLeft(NAMES)).toEqual([]);

    await show(
      <BookingDetailView {...detailProps(bookerDetail(), { state: { status: 'error', message: 'Δεν βρέθηκε αυτή η κράτηση.' } })} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Δοκίμασε ξανά');
    expect(englishLeft(NAMES)).toEqual([]);
  });
});

describe.each(CASES)('My bookings in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('error, empty and a booking', async () => {
    await show(<MyBookingsView {...myBookings({ status: 'error' } as never)} />, scheme, slider, phoneScale);
    expectGreek('Δεν ήταν δυνατή η φόρτωση των κρατήσεών σου.', 'Δοκίμασε ξανά');
    expect(englishLeft(NAMES)).toEqual([]);

    await show(<MyBookingsView {...myBookings({})} />, scheme, slider, phoneScale);
    expectGreek('Δεν έχεις επόμενες κρατήσεις.', 'Κλείσε γήπεδο');
    expect(englishLeft(NAMES)).toEqual([]);

    const booking = { id: 'b1', venue_id: 'v1', booking_day: '2026-11-17', start_time: '20:00:00', end_time: '21:00:00', format: '5-a-side' };
    await show(<MyBookingsView {...myBookings({ bookings: [booking] } as never)} />, scheme, slider, phoneScale);
    expectGreek('5x5', '20:00–21:00');
    expect(screen.getByLabelText(/^Άνοιξε την κράτηση στο Alpha Arena, /)).toBeTruthy();
    expectNotCut('Alpha Arena');
    expect(englishLeft(NAMES)).toEqual([]);
  });
});

describe.each(CASES)('The next-game card in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('who is in and who has not paid', async () => {
    const booking = { id: 'b1', venue_id: 'v1', booking_day: '2026-11-17', start_time: '20:00:00', end_time: '21:00:00', format: '5-a-side' };
    await show(<NextBookingCard booking={booking} venue={{ name: 'Alpha Arena', city: 'Limassol' }} onPress={jest.fn()} />, scheme, slider, phoneScale);
    expect(await screen.findByText('Συμμετέχουν: 2')).toBeTruthy();
    expectGreek('5x5', 'Δεν έχουν πληρώσει ακόμα: Maria');
    expect(screen.getByLabelText(/^Επόμενος αγώνας, Alpha Arena, /)).toBeTruthy();
    expectNotCut('Alpha Arena');
    // 'AA': the venue's initials. '2 players': components/ui/avatar-stack's own
    // VoiceOver label, a shared file this step doesn't change (flagged for
    // Panos in the PR).
    expect(englishLeft([...NAMES, 'AA', '2 players'])).toEqual([]);
  });
});

describe.each(CASES)('Posts, invites and the venue’s players in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('an opposition post to accept, and Your games', async () => {
    await show(
      <>
        <PostActions kind="opposition" quote={postQuote} joinedByMe={false} busy={false} error={null} onUnpublish={jest.fn()} onJoin={jest.fn()} onAccept={jest.fn()} onView={jest.fn()} />
        <PublishGames kind="players" games={[game]} busyId={null} error={null} onPublish={jest.fn()} onUnpublish={jest.fn()} />
      </>,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Αποδοχή ως αντίπαλη ομάδα', 'Οι αγώνες σου', 'Δημοσίευση');
    expect(screen.getByText(`${eur('22,75')} για την ομάδα σου ή ${eur('4,80')} ανά άτομο`)).toBeTruthy();
    expectNotCut(`${eur('22,75')} για την ομάδα σου ή ${eur('4,80')} ανά άτομο`);
    expect(screen.getByText('3 ελεύθερες θέσεις')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('inviting friends and a team', async () => {
    await show(
      <InviteMany
        testIDPrefix="booking-detail"
        teams={[{ id: 't1', name: 'Lions' }]}
        onInviteAllFriends={jest.fn(async () => ({ count: 3, error: null }))}
        onInviteTeam={jest.fn(async () => ({ count: 1, error: null }))}
      />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Κάλεσε όλους τους φίλους', 'Κάλεσε ομάδα');
    await fireEvent.press(screen.getByText('Κάλεσε όλους τους φίλους'));
    expect(await screen.findByText('Στάλθηκαν προσκλήσεις σε 3 άτομα από τους φίλους σου.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Κάλεσε ομάδα'));
    expect(screen.getByLabelText('Οι ομάδες σου')).toBeTruthy();
    await fireEvent.press(screen.getByText('Lions'));
    expect(await screen.findByText('Στάλθηκε πρόσκληση σε 1 άτομο της ομάδας Lions.')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('asking the venue for players', async () => {
    await show(<RequestPlayerSheet visible maxPlayers={3} onClose={jest.fn()} onRequest={jest.fn(async () => null)} />, scheme, slider, phoneScale);
    expectGreek('Ρώτα το γήπεδο', 'Πόσα άτομα;', 'Στείλε αίτημα');
    expect(screen.getByLabelText('Ένα άτομο λιγότερο')).toBeTruthy();
    expect(screen.getByLabelText('1 από 3')).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Need players and Need opposition', async () => {
    await show(
      <SquadNeedPanel openSpots={2} captainTeams={[]} posted={{}} busy={null} error={null} onPost={jest.fn()} onCancelPost={jest.fn()} halfPitch />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Βρες άτομα', 'Βρες αντίπαλη ομάδα');
    await fireEvent.press(screen.getByText('Βρες άτομα'));
    expectGreek('Πόσα άτομα ακόμα;', 'Επίπεδο δεξιοτήτων (προαιρετικό)', 'Θέση (προαιρετικό)', 'Αρχάριο', 'Τέρμα', 'Επίθεση', 'Χάλκινο', 'Οποιαδήποτε', 'Δημοσίευσε αίτημα', 'Κλείσιμο');
    expect(englishLeft(NAMES)).toEqual([]);
    await fireEvent.press(screen.getByText('Κλείσιμο'));
    await fireEvent.press(screen.getByText('Βρες αντίπαλη ομάδα'));
    expectGreek('Μόνο ο/η αρχηγός μιας ομάδας μπορεί να ζητήσει αντίπαλη ομάδα.');
    expect(englishLeft(NAMES)).toEqual([]);
  });
});

describe.each(CASES)('Opposition, Losers pay and Gipedo Pano in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('side B’s invite to a Losers pay game', async () => {
    await show(
      <OppositionInviteView state={{ status: 'ready', data: invite }} onRetry={jest.fn()} onPay={jest.fn()} paying={false} error={null} accepted={false} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Πληρώνουν οι χαμένοι', '5x5', 'Αποδέξου: Πληρώνουν οι χαμένοι');
    // Bug hunt 15 December, bug 7: said as the post's card says it.
    expect(screen.getByText(`${eur('45,50')} για την ομάδα σου ή ${eur('9,60')} ανά άτομο`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opposition-accept'));
    expectGreek('Πληρωμή για όλους', 'Πληρωμή μόνο για μένα', 'Διάλεξε τρόπο πληρωμής');
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('leaving a Losers pay game', async () => {
    const quote = { booking_id: 'b1', held: true, window: 'middle', held_cents: 960, capture_cents: 100, credit_cents: 0, released_cents: 860, no_credit_refunds: true } as const;
    await show(
      <LosersPayLeaveView action="leave" state={{ status: 'ready', data: quote }} onRetry={jest.fn()} onConfirm={jest.fn()} onKeep={jest.fn()} onDone={jest.fn()} />,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Αποχώρηση από τον αγώνα', 'Αυτός είναι αγώνας «Πληρώνουν οι χαμένοι».', 'Επιβεβαίωση: αποχώρηση', 'Κράτα τη θέση μου');
    expect(screen.getByText(`Από τη δέσμευσή σου ${eur('9,60')} χρεώνονται ${eur('1,00')} για την ακύρωση της θέσης σου.`)).toBeTruthy();
    expect(englishLeft(NAMES)).toEqual([]);
  });

  it('Gipedo Pano and the no-opponent choice', async () => {
    await show(
      <>
        <GipedoPanel gipedo={gipedo} live onPullOut={jest.fn(async () => null)} onChoose={jest.fn(async () => null)} />
        <NoOpponentPanel
          testID="no-opponent"
          info={{ amount_cents: 3000, choose_by: '2026-11-17T18:00:00Z', losers_pay: false } as never}
          onPayWhole={jest.fn(async () => null)}
          onCancelFree={jest.fn(async () => null)}
        />
      </>,
      scheme,
      slider,
      phoneScale,
    );
    expectGreek('Πληρώνουν οι χαμένοι', 'Απόσυρση', 'Δεν υπάρχει ακόμα αντίπαλη ομάδα');
    expect(screen.getByText(`Παίξε κανονικά: ${eur('30,00')}`)).toBeTruthy();
    expect(screen.getByText(`Πλήρωσε ${eur('30,00')} και παίξε`)).toBeTruthy();
    expect(screen.getAllByText('Δωρεάν ακύρωση').length).toBe(2);
    expect(englishLeft(NAMES)).toEqual([]);
    await fireEvent.press(screen.getByTestId('no-opponent-cancel-free'));
    expectGreek('Ο αγώνας ακυρώνεται και όλοι παίρνουν πίσω τα χρήματά τους.', 'Επιβεβαίωση: δωρεάν ακύρωση', 'Να μείνει');
  });
});
