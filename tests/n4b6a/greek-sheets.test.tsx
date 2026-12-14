// N4b-6a: the day board's sheets and sections on a Greek phone: the booking
// sheet (an app game, a walk-in, a phone booking, the venue's cancel), Block
// and Flag, a walk-in, the clash sheet and its Call them list, a closed slot,
// the calendar and the blocks and flags above it, Need players, Player
// requests, Redeem an offer, the weather strip and nudges, the Bookings list
// and the frame of a venue screen. The Greek words are there, no English is
// left but the fixtures' names and other steps' words, and nothing that
// matters is cut, at 100% and 200% (the app's slider and the phone's text
// size), light and dark. English is pinned word for word by each component's
// own tests in components/venue.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { BlockSheet } from '@/components/venue/block-sheet';
import { BookingSheet, type BookingSheetActions } from '@/components/venue/booking-sheet';
import { BookingsListView } from '@/components/venue/bookings-list-view';
import { ClashSheet } from '@/components/venue/clash-sheet';
import { DayCalendar } from '@/components/venue/day-calendar';
import { DayMarks } from '@/components/venue/day-marks';
import { MarkSheet } from '@/components/venue/mark-sheet';
import { NeedPlayersSection } from '@/components/venue/need-players-section';
import { OfferRedeemSection } from '@/components/venue/offer-redeem-section';
import { PlayerRequestsSection } from '@/components/venue/player-requests-section';
import { VenueScreen } from '@/components/venue/venue-screen';
import { WalkInSheet } from '@/components/venue/walk-in-sheet';
import { WeatherNudgesList } from '@/components/venue/weather-nudges';
import { WeatherStrip } from '@/components/venue/weather-strip';
import { i18n } from '@/lib/i18n';
import { bookingsList } from '@/lib/venue-money.fixtures';
import type { Roster } from '@/lib/venue-today';
import {
  appBooking,
  appRoster,
  blockClashes,
  blockSaved,
  counterRoster,
  dayBoard,
  PITCH_1,
  PITCH_2,
  phoneBooking,
  rosterPlayer,
  venuePlayer,
  venueQuote,
  walkIn,
} from '@/lib/venue-today.fixtures';
import { ATTRIBUTION, CALM_FORECAST } from '@/lib/weather.fixtures';
import { englishLeft, shownStrings } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, BookingSheet);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-image', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { Image: View };
});
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

// The server: the Bookings list, a checked offer code, the Need players posts.
const mockRpc = jest.fn();
const mockTables: Record<string, unknown[]> = {};
jest.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in']) query[method] = () => query;
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mockTables[table] ?? [], error: null }).then(resolve);
    return query;
  };
  return { supabase: { rpc: (...args: unknown[]) => mockRpc(...args), from: (table: string) => builder(table) } };
});
let mockOwned: Record<string, unknown> = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
jest.mock('@/lib/use-owned-venue', () => ({ useOwnedVenue: () => ({ state: mockOwned, reload: jest.fn() }) }));
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    useLocalSearchParams: () => ({ venueId: 'v1' }),
    Redirect: () => null,
    Stack: {
      Screen: ({ options }: { options: { title?: string } }) => {
        (globalThis as { mockTitle?: string }).mockTitle = options.title;
        return createElement('View', null);
      },
    },
  };
});

/** The fixtures' names and phones, Apple's and Stripe's names, codes: data, not words. */
const DATA = [
  'Nikos Georgiou',
  // The booker's avatar: the initials of a name.
  'NG',
  'Maria Georgiou',
  'Nuevo Campo',
  'Apple Weather',
  'Andreas',
  'Eleni',
  'Marios',
  'Petros',
  'Maria',
  'Pitch 1',
  'Pitch 2',
  'Pitch 3',
  'Pitch 4',
  'Pitch 5',
  'Stripe',
  'K7M2QX',
  'Futty',
  '5v5',
  '7v7',
];

function actions(): BookingSheetActions {
  return {
    tickCash: jest.fn(async () => null),
    runCollection: jest.fn(async () => null),
    markCounterPaid: jest.fn(async () => null),
    cancelCounter: jest.fn(async () => null),
    venueQuote: jest.fn(async () => ({ quote: venueQuote() })),
    venueCancel: jest.fn(async () => ({ status: 'cancelled' as const })),
    offerPlayer: jest.fn(async () => null),
    withdrawPlayer: jest.fn(async () => null),
    markArrived: jest.fn(async () => null),
    unmarkArrived: jest.fn(async () => null),
  };
}

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  // P1d: the booking sheet reads its goodwill options; none unless a test says so.
  mockRpc.mockReset().mockResolvedValue({ data: [], error: null });
  for (const key of Object.keys(mockTables)) delete mockTables[key];
  mockOwned = { status: 'ready', venue: { id: 'v1', name: 'Nuevo Campo' } };
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

/** Places that are one line by design, unchanged here: a fact pill (one short
 *  fact each) and the calendar booking box's conditions line. Listed in the PR. */
const ONE_LINE = new Set(['1 άτομο', '2 άτομα', '1 προστέθηκε', 'Αύριο', 'Οι συνθήκες ίσως είναι ακατάλληλες']);

/** Every Greek line is on screen and none is cut; no English is left. */
function expectGreek(lines: string[], data: string[] = []) {
  for (const line of lines) {
    expect(screen.getAllByText(line).length).toBeGreaterThan(0);
    if (!ONE_LINE.has(line)) expectNotCut(line);
  }
  expect(englishLeft([...DATA, ...data])).toEqual([]);
}

describe('the booking sheet', () => {
  const sheet = (roster: Roster, booking = appBooking()) => (
    <BookingSheet
      venueId="v1"
      visible
      onClose={jest.fn()}
      booking={booking}
      state={{ status: 'ready', roster }}
      onRetry={jest.fn()}
      actions={actions()}
      playerRequest={{ players: 2, players_added: 1 }}
    />
  );

  it.each(CASES)('%s, %s: an app game, its players and its venue players', async (scheme, _l, slider, phone) => {
    const roster = appRoster({
      players: [
        rosterPlayer({ is_booker: true, state: 'cash', cash_cents: 600, attendance: 'checked_in', check_in_method: 'venue', can_unmark_arrived: true }),
        rosterPlayer({ share_id: 's2', profile_id: 'u2', name: null, state: 'covered', no_show_count: 2, can_mark_arrived: true }),
      ],
      venue_players: [venuePlayer({ can_withdraw: true })],
      can_offer_player: true,
      can_run_collection: true,
      collection_started: false,
    });
    await show(sheet(roster), scheme, slider, phone);
    expectGreek([
      // Retest 14 December: the time is the title; the booker has their own card.
      '18:00–19:00',
      'Εφαρμογή',
      'Έκανε την κράτηση',
      'Πληρωμή',
      'Χρέωση',
      'Παρουσία',
      'Άτομα',
      'Μετρητά, δεν πληρώθηκαν ακόμα',
      'Σημειώθηκε από το γήπεδο',
      'Αναίρεση άφιξης',
      'Σημείωσε 6,00 € ως πληρωμένα',
      'Ένα άτομο',
      'Πληρώθηκε από το άτομο που έκανε την κράτηση',
      '2 απουσίες εδώ',
      'Σημείωσε άφιξη',
      'Παίκτες του γηπέδου',
      'Ζητήθηκε άτομο',
      '2 άτομα',
      '1 προστέθηκε',
      'Πρότεινε άτομο',
      'Κάνε την είσπραξη τώρα',
      'Ακύρωσε την κράτηση',
    ]);
  });

  it.each(CASES)('%s, %s: offering a player by name, then the venue’s cancel quote', async (scheme, _l, slider, phone) => {
    await show(sheet(appRoster({ can_offer_player: true, venue_players: [] })), scheme, slider, phone);
    await fireEvent.press(screen.getByText('Πρότεινε άτομο'));
    expectGreek(['Όνομα ατόμου', 'Το άτομο παίζει δωρεάν. Τα ποσά της ομάδας δεν αλλάζουν.', 'Πρότεινε το άτομο', 'Πίσω']);
    await fireEvent.changeText(screen.getByLabelText('Όνομα ατόμου'), 'Eleni');
    expectGreek(['Eleni: παίζει δωρεάν. Τα ποσά της ομάδας δεν αλλάζουν.', 'Πρότεινε: Eleni']);
    await fireEvent.press(screen.getByText('Ακύρωσε την κράτηση'));
    await act(async () => {});
    expectGreek(['Η κράτηση ακυρώνεται και τα γήπεδα ελευθερώνονται. Ενημερώνονται όλοι οι παίκτες.', 'Διατήρησε την κράτηση']);
  });

  it.each(CASES)('%s, %s: a walk-in, marked paid with a second tap, then cancelled', async (scheme, _l, slider, phone) => {
    await show(sheet(counterRoster({ paid_method: null, paid_at: null }), walkIn()), scheme, slider, phone);
    expectGreek(['Επί τόπου', 'Δεν πληρώθηκε', 'Σημείωσε πληρωμή μετρητών', 'Σημείωσε πληρωμή με κάρτα', 'Ακύρωσε την κράτηση επί τόπου']);
    await fireEvent.press(screen.getByText('Σημείωσε πληρωμή με κάρτα'));
    expect(screen.getByText(/^Επιβεβαίωσε .* με κάρτα$/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Ακύρωσε την κράτηση επί τόπου'));
    expectGreek(['Το γήπεδο ελευθερώνεται για νέες κρατήσεις.', 'Ακύρωσέ την', 'Κράτησέ την']);
  });

  it('a paid phone booking, a training slot, an error', async () => {
    await show(sheet(counterRoster({ source: 'phone', paid_method: 'card' }), phoneBooking()), 'light', 1, 1);
    expectGreek(['Τηλέφωνο', 'Πληρώθηκε με κάρτα', 'Ακύρωσε την τηλεφωνική κράτηση']);
    const training = { ...appRoster(), kind: 'owner_block', note: null, players: [] } as unknown as Roster;
    await show(sheet(training, appBooking({ kind: 'owner_block' })), 'dark', 1, 1);
    expectGreek(['Προπόνηση. Διαχειρίσου τη στις «Επαναλαμβανόμενες προπονήσεις».']);
    await show(
      <BookingSheet venueId="v1" visible onClose={jest.fn()} booking={appBooking()} state={{ status: 'error', message: 'x' }} onRetry={jest.fn()} actions={actions()} />,
      'light',
      2,
      1,
    );
    expectGreek(['Δοκίμασε ξανά']);
  });
});

describe('Block, Flag conditions and a closed slot', () => {
  it.each(CASES)('%s, %s: Block pitches and Flag conditions, the whole day or a time range', async (scheme, _l, slider, phone) => {
    await show(
      <MarkSheet visible mode="block" pitches={[PITCH_1, PITCH_2]} onAddWalkIn={jest.fn()} onClose={jest.fn()} onBlock={jest.fn(async () => null)} onFlag={jest.fn(async () => null)} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Αποκλεισμός γηπέδων', 'Όλα τα γήπεδα', 'Όλη την ημέρα', 'Χρονικό διάστημα', 'Λόγος (προαιρετικό)', 'Πρόσθεσε κράτηση επί τόπου']);
    await fireEvent.press(screen.getByTestId('mark-sheet-time-range'));
    expectGreek(['Από', 'Έως']);
    await fireEvent.press(screen.getAllByText('Δήλωσε κακές συνθήκες')[0]);
    expectGreek([
      'Ενημερώνονται όλοι οι παίκτες με κράτηση τότε. Ισχύουν οι κανονικοί όροι ακύρωσης.',
      'Σημείωση (προαιρετικό)',
      'Δήλωσε και ειδοποίησε',
    ]);
  });

  it.each(CASES)('%s, %s: a closed slot', async (scheme, _l, slider, phone) => {
    const block = { id: 'blk', pitch_id: 'p1', starts_at: '09:00:00', ends_at: '10:00:00', reason: null };
    await show(<BlockSheet visible block={block} label="Pitch 1 · 09:00–10:00" onClose={jest.fn()} onRemove={jest.fn(async () => null)} />, scheme, slider, phone);
    expectGreek(['Κλειστές ώρες', 'Η αφαίρεση ανοίγει ξανά αυτές τις ώρες. Οι κλεισμένοι αγώνες μένουν.', 'Άρση αποκλεισμού', 'Άφησέ το']);
  });
});

describe('a walk-in or phone booking', () => {
  it.each(CASES)('%s, %s: the venue’s price, 5x5 and 7x7, the buttons', async (scheme, _l, slider, phone) => {
    await show(
      <WalkInSheet visible onClose={jest.fn()} venueId="v1" day="2026-12-12" pitch={PITCH_2} start="18:00" loadPrice={async () => ({ cents: 5000 })} onAdd={jest.fn(async () => null)} />,
      scheme,
      slider,
      phone,
    );
    await act(async () => {});
    expectGreek([
      'Επί τόπου',
      'Τηλέφωνο',
      '60 λεπτά',
      '5x5',
      '7x7',
      'Όνομα',
      'Αριθμός τηλεφώνου',
      'Τιμή',
      'Η τιμή σου είναι 50,00 €. Άλλαξέ την για έκπτωση.',
      'Προσθήκη, πληρωμή με μετρητά',
      'Προσθήκη χωρίς πληρωμή',
    ]);
  });

  it('no price set, or no free slot picked', async () => {
    await show(
      <WalkInSheet visible onClose={jest.fn()} venueId="v1" day="2026-12-12" pitch={PITCH_1} start="18:00" loadPrice={async () => ({ cents: null })} onAdd={jest.fn(async () => null)} />,
      'light',
      1,
      1,
    );
    await act(async () => {});
    expectGreek(['Δεν υπάρχει τιμή για αυτή την ώρα. Γράψε τι χρεώνεις.']);
    await show(
      <WalkInSheet visible onClose={jest.fn()} venueId="v1" day="2026-12-12" pitch={null} start={null} loadPrice={async () => ({ cents: null })} onAdd={jest.fn(async () => null)} />,
      'dark',
      1,
      2,
    );
    expectGreek(['Νέα κράτηση', 'Διάλεξε ελεύθερη ώρα στο ημερολόγιο.']);
  });
});

describe('the clash sheet', () => {
  it.each(CASES)('%s, %s: app bookings, walk-ins and phone, Stripe’s fees, then Call them', async (scheme, _l, slider, phone) => {
    const onConfirm = jest.fn(async () => ({ status: 'saved' as const, saved: blockSaved() }));
    await show(
      <ClashSheet
        visible
        label="Pitch 1 · 18:00–20:00"
        clashes={blockClashes({ venue_stripe_fee_cents: 125 })}
        onReload={jest.fn()}
        onMove={jest.fn(async () => null)}
        onConfirm={onConfirm}
        onChanged={jest.fn()}
        onClose={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Αγώνες που συμπίπτουν', 'Κρατήσεις μέσω εφαρμογής', 'Επί τόπου και τηλεφωνικές', 'Άλλαξε γήπεδο', 'Αποκλεισμός και ακύρωση', 'Πίσω']);
    expect(screen.getByTestId('clash-sheet-fee').props.children).toBe('Χρεώσεις Stripe για αυτές τις πληρωμές: 1,25 €');
    await fireEvent.press(screen.getByTestId('clash-sheet-confirm'));
    await act(async () => {});
    expectGreek(['Τηλεφώνησέ τους', 'Κλείσιμο']);
    expect(screen.getByLabelText('Κλήση: Maria')).toBeTruthy();
  });
});

describe('the calendar and the blocks and flags above it', () => {
  const board = dayBoard({
    day: '2026-12-12',
    bookings: [appBooking({ start_time: '06:00:00' }), walkIn()],
    blocks: [{ id: 'blk', pitch_id: 'p2', starts_at: '09:00:00', ends_at: '10:00:00', reason: 'Resurfacing' }],
    flags: [{ id: 'f1', pitch_id: null, starts_at: '18:00:00', ends_at: '20:00:00', note: null }],
  });

  it.each(CASES)('%s, %s: pitches, bookings, blocked and flagged slots, every VoiceOver line in Greek', async (scheme, _l, slider, phone) => {
    await show(
      <>
        <DayMarks board={board} busy={null} onRemoveBlock={jest.fn()} onClearFlag={jest.fn()} />
        <DayCalendar board={board} clock={{ today: '2026-12-12', now: '08:00' }} onOpenBooking={jest.fn()} onAddAt={jest.fn()} onFlagAt={jest.fn()} onBlockAt={jest.fn()} />
      </>,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Κλειστό για νέες κρατήσεις', 'Οι συνθήκες ίσως είναι ακατάλληλες', 'Αποκλεισμένο', 'Κακές συνθήκες'], ['Resurfacing']);
    // The time first and never cut; the format goes when there is no room.
    expect(screen.getByText(/^Νωρίτερη έναρξη · 06:00–19:00/)).toBeTruthy();
    expect(screen.getByLabelText('Pitch 2, 09:00, αποκλεισμένο. Άρση αποκλεισμού')).toBeTruthy();
    expect(screen.getByLabelText('Pitch 2, 07:00, πέρασε')).toBeTruthy();
    expect(screen.getByLabelText('Pitch 1, 23:30, πολύ αργά για έναρξη αγώνα')).toBeTruthy();
    expect(screen.getByLabelText('Pitch 2, 18:00, ελεύθερο, οι συνθήκες ίσως είναι ακατάλληλες. Αποκλεισμός ή δήλωση συνθηκών, ή πρόσθεσε κράτηση επί τόπου')).toBeTruthy();
    expect(screen.getByLabelText('Pitch 2, 10:00, ελεύθερο. Πρόσθεσε κράτηση επί τόπου ή τηλεφωνική')).toBeTruthy();
  });

  it('a venue with no pitches yet, and a closed pitch', async () => {
    await show(<DayCalendar board={dayBoard({ pitches: [], bookings: [] })} clock={{ today: '2026-11-16', now: '08:00' }} onOpenBooking={jest.fn()} onAddAt={jest.fn()} onFlagAt={jest.fn()} onBlockAt={jest.fn()} />, 'light', 1, 1);
    expectGreek(['Δεν έχουν ρυθμιστεί ακόμα γήπεδα εδώ.']);
    const closed = dayBoard({ pitches: [{ ...PITCH_1, is_open: false }], bookings: [] });
    await show(<DayCalendar board={closed} clock={{ today: '2026-11-16', now: '06:00' }} onOpenBooking={jest.fn()} onAddAt={jest.fn()} onFlagAt={jest.fn()} onBlockAt={jest.fn()} />, 'dark', 1, 1);
    expectGreek(['Κλειστό']);
    expect(screen.getByLabelText('Pitch 1, 12:00, κλειστό')).toBeTruthy();
  });
});

describe('the sections under the calendar', () => {
  it.each(CASES)('%s, %s: Player requests, Need players, Redeem an offer', async (scheme, _l, slider, phone) => {
    mockTables.squad_posts = [{ id: 'post1', type: 'players', players_needed: 2, venue_booking_id: 'b-app', status: 'open' }];
    mockTables.squad_post_joiners = [];
    const request = { id: 'r1', booking_id: 'b-app', booking_day: '2026-12-13', start_time: '18:00:00', end_time: '19:00:00', requested_by: 'Nikos Georgiou', players: 1, players_added: 0 };
    await show(
      <>
        <PlayerRequestsSection requests={[request]} today="2026-12-12" onOffer={jest.fn()} />
        <NeedPlayersSection bookings={[appBooking()]} />
        <OfferRedeemSection venueId="v1" />
      </>,
      scheme,
      slider,
      phone,
    );
    await act(async () => {});
    expectGreek(['Αιτήματα για παίκτες', 'Αύριο', '1 άτομο', 'Χρειάζονται παίκτες', 'Πρόσθεσε άτομο από το γήπεδο', 'Εξαργύρωση προσφοράς', 'Κωδικός προσφοράς', 'Έλεγξε τον κωδικό']);
    expect(screen.getByLabelText('Πρότεινε άτομο: Nikos Georgiou')).toBeTruthy();
    await fireEvent.press(screen.getByText('Πρόσθεσε άτομο από το γήπεδο'));
    expectGreek(['Άτομο από το γήπεδο', 'Προσθήκη', 'Άκυρο']);
  });

  it('a checked offer code, then redeemed', async () => {
    const code = { code: 'K7M2QX', expires_at: '', redeemed_at: null, offer: { id: 'o1', name: 'Frappé', description: null, offer_text: null, price_cents: 500, offer_price_cents: 350, photo_path: null } };
    mockRpc.mockResolvedValue({ data: code, error: null });
    await show(<OfferRedeemSection venueId="v1" />, 'light', 2, 1);
    await fireEvent.changeText(screen.getByLabelText('Κωδικός προσφοράς'), 'K7M2QX');
    await fireEvent.press(screen.getByText('Έλεγξε τον κωδικό'));
    expectGreek(['3,50 € (κανονικά 5,00 €)', 'Εξαργύρωσε'], ['Frappé']);
    await fireEvent.press(screen.getByText('Εξαργύρωσε'));
    expectGreek(['Εξαργυρώθηκε: Frappé.'], ['Frappé']);
  });
});

describe('the weather', () => {
  it.each(CASES)('%s, %s: the bad-forecast nudge and the strip', async (scheme, _l, slider, phone) => {
    const forecast = { ...CALM_FORECAST, rain_chance_pct: 80, rain_mm: 2.4, wind_kmh: 40, warnings: ['heavy_rain', 'wind'] as const, condition: 'Rain' };
    const nudges = { attribution: ATTRIBUTION, slots: [{ day: '2026-12-13', start: '18:00', end: '19:00', booking_id: 'b-app', pitch_ids: ['p1'], forecast: { ...forecast, warnings: [...forecast.warnings] } }] };
    await show(
      <>
        <WeatherNudgesList nudges={nudges} today="2026-12-12" busy={null} onFlag={jest.fn()} />
        <WeatherStrip weather={{ attribution: ATTRIBUTION, window: { day: '2026-12-13', start: '18:00', end: '19:00', status: 'forecast', forecast: { ...forecast, warnings: [...forecast.warnings] } } }} title="Καιρός" />
      </>,
      scheme,
      slider,
      phone,
    );
    expectGreek([
      'Κακή πρόγνωση',
      'Αύριο 18:00–19:00',
      'Δυνατή βροχή, άνεμος 40 χλμ/ώ',
      'Δήλωσε κακές συνθήκες',
      'Πρόγνωση για δυνατή βροχή. Πρόγνωση για δυνατό αέρα. Το γήπεδο μπορεί να ακυρώσει αυτή την κράτηση.',
      '19° · Βροχή στις 18:00',
      'Βροχή 80% · 2,4 χλστ. · Άνεμος 40 χλμ/ώ',
      'Πηγές δεδομένων',
    ]);
  });

  it('a game too far ahead for a forecast', async () => {
    await show(<WeatherStrip weather={{ attribution: null, window: { day: '2027-01-30', start: '18:00', end: '19:00', status: 'out_of_range' } }} />, 'dark', 1, 2);
    expectGreek(['Η πρόγνωση θα είναι διαθέσιμη πιο κοντά στην ημερομηνία']);
  });
});

describe('the Bookings list and a venue screen’s frame', () => {
  it.each(CASES)('%s, %s: filters, rows and the dates', async (scheme, _l, slider, phone) => {
    mockRpc.mockResolvedValue({ data: bookingsList(), error: null });
    await show(<BookingsListView venueId="v1" />, scheme, slider, phone);
    await act(async () => {});
    // N4b-6b: the statuses' own words (lib/venue-money's) are Greek too.
    expectGreek([
      'Από',
      'Έως',
      'Όλες οι πηγές',
      'Εφαρμογή',
      'Επί τόπου',
      'Τηλέφωνο',
      'Όλες οι καταστάσεις',
      'Αναμονή πληρωμής',
      'Επιβεβαιωμένη',
      'Ακυρωμένη',
    ]);
    // The row's subtitle, read as one line (the amounts the server sent, the Greek way).
    expect(shownStrings()).toContain(
      'Maria Georgiou · Επί τόπου · 5v5\n+35799000001\nΗ τιμή σου 60,00\u00A0€ · χρέωση 50,00\u00A0€ · πληρώθηκε με μετρητά',
    );
    expect(screen.getByLabelText('Νωρίτερη ημερομηνία έναρξης')).toBeTruthy();
    expect(screen.getByLabelText('Αργότερη ημερομηνία λήξης')).toBeTruthy();
  });

  it('how many are in: one and many, and 0 reads as many (Anghelo, review of #426)', async () => {
    const app = bookingsList()[0];
    mockRpc.mockResolvedValue({
      data: [
        app,
        { ...app, id: 'j1', capacity: null, joined: 1 },
        { ...app, id: 'j2', capacity: null, joined: 2 },
        { ...app, id: 'j0', capacity: null, joined: 0 },
      ],
      error: null,
    });
    await show(<BookingsListView venueId="v1" />, 'light', 1, 1);
    await act(async () => {});
    expect(screen.getByTestId('booking-b1')).toHaveTextContent(/Συμμετέχουν 7 από 10/);
    expect(screen.getByTestId('booking-j1')).toHaveTextContent(/Συμμετέχει: 1(?!\d)/);
    expect(screen.getByTestId('booking-j2')).toHaveTextContent(/Συμμετέχουν: 2(?!\d)/);
    expect(screen.getByTestId('booking-j0')).toHaveTextContent(/Συμμετέχουν: 0(?!\d)/);
  });

  it('no bookings in these dates', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await show(<BookingsListView venueId="v1" />, 'light', 1, 1);
    await act(async () => {});
    expectGreek(['Δεν υπάρχουν κρατήσεις σε αυτές τις ημερομηνίες.', 'Αναμονή πληρωμής', 'Επιβεβαιωμένη', 'Ακυρωμένη']);
  });

  it('a venue not linked to this account, or a load error', async () => {
    mockOwned = { status: 'not_found' };
    await show(<VenueScreen title="Κρατήσεις">{() => null}</VenueScreen>, 'light', 1, 1);
    expectGreek(['Αυτό το γήπεδο δεν είναι συνδεδεμένο με τον λογαριασμό σου.']);
    mockOwned = { status: 'error', message: 'Δεν ήταν δυνατή η φόρτωση.' };
    await show(<VenueScreen title="Κρατήσεις">{() => null}</VenueScreen>, 'dark', 2, 1);
    expectGreek(['Δοκίμασε ξανά']);
    expect(shownStrings().some((s) => /[A-Za-z]{2,}/.test(s))).toBe(false);
  });
});
