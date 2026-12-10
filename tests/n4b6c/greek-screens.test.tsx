// N4b-6c: venue setup and the venue page on a Greek phone: Pitches (the
// list, a pitch's sheet and its confirm step, a combination), Prices and a
// price's sheet, Opening hours and a day's sheet with its confirm step,
// Closures and the add sheet, Photos, Amenities, Food and drink with an
// item's sheet, Contact, the setup card, the recurring training slots, the
// venue page's Home, Book and Facilities, and the setup screens' and Played
// venues' titles. The Greek words are there, no English is left but the
// fixtures' names and what the venue typed (user data), other steps' words
// (N4b-4's spoken amounts and pitch details) and brand names, and nothing
// that matters is cut, at 100% and 200% (the app's slider and the phone's
// text size), light and dark. English is pinned word for word by each
// component's own tests in components/venue.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Modal } from 'react-native';

import VenueMyVenuesScreen from '@/app/my-venues';
import VenueAmenitiesScreen from '@/app/venue-amenities';
import VenueClosuresScreen from '@/app/venue-closures';
import VenueContactScreen from '@/app/venue-contact';
import VenueHoursScreen from '@/app/venue-hours';
import VenueMenuScreen from '@/app/venue-menu';
import VenuePhotosScreen from '@/app/venue-photos';
import VenuePitchesScreen from '@/app/venue-pitches';
import VenuePricesScreen from '@/app/venue-prices';
import { loadWithFile } from '@/components/ui/test-utils';
import { AmenitiesView } from '@/components/venue/amenities-view';
import { ClosuresView } from '@/components/venue/closures-view';
import { ContactForm } from '@/components/venue/contact-view';
import { HoursView } from '@/components/venue/hours-view';
import { MenuView } from '@/components/venue/menu-view';
import { PhotosView } from '@/components/venue/photos-view';
import { PitchesView } from '@/components/venue/pitches-view';
import { PricesView } from '@/components/venue/prices-view';
import { SetupChecklistView } from '@/components/venue/setup-checklist';
import { resetMedia, resetRpc, rpc as mockRpcFn, rpcReplies, storage as mockStorage } from '@/components/venue/setup-test-helpers';
import { TrainingSlotsSection } from '@/components/venue/training-slots-section';
import { VenuePageView, type VenuePageViewProps } from '@/components/venue/venue-page-view';
import { i18n } from '@/lib/i18n';
import type { VenuePageData } from '@/lib/venue-page';
import { PITCH_A, venueSetup } from '@/lib/venue-setup.fixtures';
import { englishLeft, shownStrings } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

loadWithFile(Modal, Image, PitchesView, VenuePageView);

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
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (fn: string, args: unknown) => mockRpcFn(fn, args), storage: { from: () => mockStorage } },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: {} }));
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  return { __esModule: true, default: (props: object) => React.createElement(View, props), DateTimePickerAndroid: { open: jest.fn() } };
});
// The setup screens' frame: the title it is given, and the view for one venue.
jest.mock('@/components/venue/venue-screen', () => {
  const { Text: RNText, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    VenueScreen: ({ title }: { title: string }) => React.createElement(View, null, React.createElement(RNText, null, title)),
  };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/lib/match/use-profile-summary', () => ({ useMyVenues: () => ({ status: 'ready', venues: [], reload: jest.fn() }) }));
jest.mock('@/components/match/venues-list', () => ({ VenuesList: () => null }));
jest.mock('expo-router', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: () => {},
    router: { push: jest.fn(), back: jest.fn() },
    Stack: {
      Screen: ({ options }: { options: { title?: string } }) => {
        (globalThis as { mockTitle?: string }).mockTitle = options.title;
        return createElement('View', null);
      },
    },
  };
});
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

/** Data, not words: the fixtures' venues, pitches, closures, menu, notes and
 *  contacts (what the venue typed stays as typed), brand names, a pitch's
 *  surface, initials, and other steps' words: the amounts VoiceOver reads
 *  (lib/payments-activity's spokenEuros) and a pitch row's details
 *  (lib/booking-v2's pitchDetails), both N4b-4's. */
const DATA = [
  'E2E Pitch iOS Indoor Number Three',
  'Physio on Saturdays',
  'Lemonade after your match',
  'Lemonade',
  '2 Aristidou Street, Latsia',
  'Nicosia (Strovolos)',
  'nuevocampo.example.com',
  'Nuevo Campo',
  'Pitch Point',
  'Pitch 1',
  'Pitch 2',
  'Pitch 3',
  'Pitch A',
  'Pitch B',
  'Pitch C',
  'Under the roof',
  'Christmas',
  'With tomato and mint',
  'After your game',
  'Halloumi wrap',
  'Ice cream',
  'Keo beer',
  'Frappé',
  'Drinks',
  'Food',
  'vegetarian',
  '20 spaces',
  'U14 academy training',
  'Artificial grass',
  'Andreas K',
  'Lions',
  'Bibs',
  'free',
  'Futty AI',
  'Futty',
  'PDF', // the same word in Greek («Ανέβασε φωτογραφία ή PDF»)
  'Google',
  'Wi-Fi',
  'email',
  'Email',
  'NC',
  'AK',
  '3G',
  'Outdoor',
  'Indoor',
  'euros',
  'euro',
  'cents',
];

/** Every Greek line is on screen and none is cut; no English is left. */
function expectGreek(lines: string[], data: string[] = []) {
  for (const line of lines) {
    expect(screen.getAllByText(line).length).toBeGreaterThan(0);
    expectNotCut(line);
  }
  expect(englishLeft([...DATA, ...data])).toEqual([]);
}

function expectShown(text: string) {
  expect(shownStrings()).toContain(text);
}

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;
const title = () => (globalThis as { mockTitle?: string }).mockTitle;

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(async () => {});
}

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
  resetRpc();
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('Pitches', () => {
  it.each(CASES)('%s, %s: the list, a pitch’s sheet, closing it, a combination', async (scheme, _l, slider, phone) => {
    await show(<PitchesView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Γήπεδα', 'Προσθήκη γηπέδου', 'Συνδυασμοί', 'Προσθήκη συνδυασμού', '7x7: Pitch A + Pitch B']);
    expectShown('5x5 · 3G · Εξωτερικό');
    expectShown('Κλειστό · 7x7 · Εξωτερικό');
    expect(screen.getByLabelText('Αφαίρεση συνδυασμού 7x7: Pitch A + Pitch B')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(`pitch-${PITCH_A}`));
    expectGreek([
      'Μέγεθος',
      'Αγώνες που δέχεται',
      'Υπάρχουν προγραμματισμένοι αγώνες, οπότε το μέγεθος και οι μορφές δεν μπορούν να αλλάξουν.',
      'Αποθήκευση γηπέδου',
      'Κλείσιμο γηπέδου',
      'Το κλείσιμο σταματά τις νέες κρατήσεις. Οι αγώνες με κράτηση γίνονται κανονικά.',
      'Διαγραφή γηπέδου',
      'Σε αυτό το γήπεδο έχουν γίνει αγώνες. Μπορεί μόνο να κλείσει.',
      'Εσωτερικό',
      'Εξωτερικό',
    ]);
    expect(screen.getAllByText('5x5').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Όνομα')).toBeTruthy();
    expect(screen.getByLabelText('Επιφάνεια')).toBeTruthy();
    expect(screen.getByLabelText('Εσωτερικό ή εξωτερικό')).toBeTruthy();
    await fireEvent.press(screen.getByText('Κλείσιμο γηπέδου'));
    expectGreek(['Pitch A: έχει προγραμματισμένους αγώνες. Γίνονται κανονικά· οι παίκτες ενημερώνονται.', 'Επιβεβαίωση κλεισίματος', 'Πίσω']);
  });

  it('a new combination’s sheet', async () => {
    await show(<PitchesView venueId="v1" />, 'light', 1, 1);
    await settle();
    await fireEvent.press(screen.getAllByText('Προσθήκη συνδυασμού')[0]);
    expectGreek(['Μορφή', 'Γήπεδα που ενώνονται (δύο ή περισσότερα)', '9x9', '11x11']);
  });
});

describe('Prices', () => {
  it.each(CASES)('%s, %s: each format’s price and a price’s sheet', async (scheme, _l, slider, phone) => {
    await show(<PricesView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek([
      'Τιμές ανά ώρα',
      'Οι νέες τιμές ισχύουν μόνο για νέες κρατήσεις.',
      `${eur('50,00')} την ώρα`,
      `${eur('70,00')} την ώρα`,
      'Χωρίς τιμή, δεν μπορεί να κλειστεί',
      '6x6',
    ]);
    await fireEvent.press(screen.getByTestId('price-5-a-side'));
    expectGreek(['Τιμή 5x5', 'Αποθήκευση τιμής', 'Αφαίρεση τιμής', 'Χωρίς τιμή, δεν γίνονται κρατήσεις για 5x5 εδώ.']);
    expect(screen.getByLabelText('Τιμή ανά ώρα')).toBeTruthy();
    expect(screen.getByText('Σε ευρώ, όπως 50 ή 50,50.')).toBeTruthy();
  });
});

describe('Opening hours', () => {
  it.each(CASES)('%s, %s: the week, a day’s sheet, and closing a day asks first', async (scheme, _l, slider, phone) => {
    await show(<HoursView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Ωράριο λειτουργίας', 'Δευτέρα', 'Σάββατο', 'Κυριακή', '09:00–μεσάνυχτα', 'Κλειστό']);
    await fireEvent.press(screen.getByTestId('hours-day-6'));
    expectGreek(['Ανοιχτά', 'Κλειστά', 'Ανοίγει', 'Κλείνει', 'Μεσάνυχτα', 'Αποθήκευση']);
    expect(screen.getByLabelText('Σάββατο ανοιχτά ή κλειστά')).toBeTruthy();
    await fireEvent.press(screen.getByText('Κλειστά'));
    await fireEvent.press(screen.getByText('Αποθήκευση'));
    expectGreek([
      'Οι αγώνες με κράτηση εκείνη την ώρα γίνονται κανονικά· οι παίκτες τους ενημερώνονται.',
      'Αποθήκευση ωραρίου',
      'Πίσω',
    ]);
  });
});

describe('Closures', () => {
  it.each(CASES)('%s, %s: the closures and the add sheet', async (scheme, _l, slider, phone) => {
    await show(<ClosuresView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Κλειστές ημέρες', 'Προσθήκη κλειστών ημερών', 'Πέμ 24 Δεκ 2026 – Σάβ 26 Δεκ 2026']);
    expect(screen.getByLabelText('Αφαίρεση: Πέμ 24 Δεκ 2026 – Σάβ 26 Δεκ 2026')).toBeTruthy();
    await fireEvent.press(screen.getByText('Προσθήκη κλειστών ημερών'));
    expectGreek(['Πρώτη μέρα', 'Τελευταία μέρα', 'Προαιρετικό, για το προσωπικό σου.']);
    expect(screen.getByLabelText('Αιτία')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('closure-add'));
    expectGreek(['Επιβεβαίωση']);
  });

  it('none coming up', async () => {
    resetRpc(venueSetup({ closures: [] }));
    await show(<ClosuresView venueId="v1" />, 'dark', 2, 1);
    await settle();
    expectGreek(['Δεν υπάρχουν προγραμματισμένες κλειστές ημέρες.']);
  });
});

describe('Photos, amenities, food and drink', () => {
  it.each(CASES)('%s, %s: Photos', async (scheme, _l, slider, phone) => {
    resetMedia();
    await show(<PhotosView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Φωτογραφίες', '3 από 10 φωτογραφίες', 'Προσθήκη φωτογραφίας', 'Εξώφυλλο', 'Φωτογραφία 2', 'Ορισμός εξωφύλλου', 'Μετακίνηση πίσω', 'Αφαίρεση']);
    await fireEvent.press(screen.getAllByText('Αφαίρεση')[0]);
    expectGreek(['Οι παίκτες δεν θα βλέπουν πια αυτή τη φωτογραφία.', 'Αφαίρεση φωτογραφίας']);
  });

  it('Photos: before the permission', async () => {
    resetMedia();
    rpcReplies.venue_media = () => ({
      data: { max_photos: 10, photo_permission: null, photos: [], amenities: [], items: [] },
      error: null,
    });
    await show(<PhotosView venueId="v1" />, 'light', 1, 2);
    await settle();
    expectGreek([
      'Πριν προσθέσεις φωτογραφίες',
      'Οι φωτογραφίες είναι δικές μας και το Futty μπορεί να τις δείχνει στην εφαρμογή.',
      'Επιβεβαίωση',
      'Δεν υπάρχουν φωτογραφίες ακόμα.',
    ]);
  });

  it.each(CASES)('%s, %s: Amenities', async (scheme, _l, slider, phone) => {
    resetMedia();
    await show(<AmenitiesView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Παροχές', 'Πάρκινγκ', 'Αποδυτήρια', 'Σαλιάρες', 'Άλλο', 'Αποθήκευση παροχών', 'Προαιρετικό.']);
    expect(screen.getByLabelText('Σημείωση: Πάρκινγκ')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: Food and drink and an item’s sheet', async (scheme, _l, slider, phone) => {
    resetMedia();
    await show(<MenuView venueId="v1" />, scheme, slider, phone);
    await settle();
    expectGreek(['Φαγητό και ποτό', 'Προσθήκη είδους', 'Άλλα']);
    expectShown(`${eur('4,00')} · προσφορά μετά τον αγώνα ${eur('3,00')} · Δευ–Παρ, 17:00–23:00`);
    expectShown(`Απενεργοποιημένο · ${eur('2,50')}`);
    await fireEvent.press(screen.getByTestId('item-i2'));
    expectGreek([
      'Είδος μενού',
      'Προσφορά μετά τον αγώνα',
      'Μέρες',
      'Δευ',
      'Κυρ',
      'Όλη την ημέρα',
      'Συγκεκριμένες ώρες',
      'Από',
      'Έως',
      'Αποθήκευση είδους',
      'Φωτογραφία',
      'Προσθήκη φωτογραφίας',
      'Σειρά και ορατότητα',
      'Απενεργοποίηση',
      'Οι παίκτες βλέπουν αυτό το είδος.',
      'Διαγραφή είδους',
    ]);
    expect(screen.getByLabelText('Κατηγορία')).toBeTruthy();
    expect(screen.getByLabelText('Τιμή προσφοράς')).toBeTruthy();
    expect(screen.getByLabelText('Διατροφικές ετικέτες')).toBeTruthy();
    expect(screen.getByLabelText('Όλη την ημέρα ή συγκεκριμένες ώρες')).toBeTruthy();
    await fireEvent.press(screen.getByText('Διαγραφή είδους'));
    expectGreek(['Οι παίκτες δεν θα το βλέπουν. Οι κωδικοί που έχουν ήδη δοθεί διατηρούνται.', 'Επιβεβαίωση διαγραφής']);
  });
});

describe('Contact and the setup card', () => {
  it.each(CASES)('%s, %s: Contact', async (scheme, _l, slider, phone) => {
    const onSave = jest.fn(async () => ({ saved: null, error: 'Δέχεται μόνο συνδέσμους κριτικών Google. Αντίγραψε τον δικό σου από το Google Maps.', field: 'google_review_url' as const }));
    await show(<ContactForm initial={{ phone: null, website: null, google_review_url: null, email: null }} onSave={onSave} />, scheme, slider, phone);
    expectGreek(['Επικοινωνία', 'Αποθήκευση στοιχείων']);
    for (const label of ['Τηλέφωνο', 'Ιστότοπος', 'Σύνδεσμος κριτικών Google', 'Email']) expect(screen.getByLabelText(label)).toBeTruthy();
    await fireEvent.press(screen.getByText('Αποθήκευση στοιχείων'));
    await settle();
    expectGreek(['Δέχεται μόνο συνδέσμους κριτικών Google. Αντίγραψε τον δικό σου από το Google Maps.'], ['Maps', 'Email']);
  });

  it.each(CASES)('%s, %s: the setup card', async (scheme, _l, slider, phone) => {
    const data = { photos: true, amenities: false, menu: false, hours: true, contact: false, pitches: true, prices: false, complete: false };
    await show(<SetupChecklistView state={{ status: 'ready', data }} onOpen={jest.fn()} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Ρυθμίσεις γηπέδου', 'Φωτογραφίες', 'Παροχές', 'Φαγητό και ποτό', 'Ωράριο λειτουργίας', 'Τηλέφωνο και ιστότοπος', 'Τιμές']);
  });
});

describe('Recurring training slots', () => {
  it.each(CASES)('%s, %s: the series and a new one', async (scheme, _l, slider, phone) => {
    rpcReplies.venue_training_series = () => ({
      data: {
        series: [
          {
            id: 's1',
            old: false,
            weekday: 1,
            start_time: '18:00:00',
            end_time: '19:30:00',
            pitch_names: ['Pitch 1', 'Pitch 2'],
            note: 'U14 academy training',
            dates_left: 4,
            booking_ids: [],
          },
        ],
        pitches: [
          { id: 'p1', name: 'Pitch 1' },
          { id: 'p2', name: 'Pitch 2' },
        ],
      },
      error: null,
    });
    await show(<TrainingSlotsSection venue={{ id: 'v1', name: 'Nuevo Campo', base_pitches: 2 }} userId="u1" today="2026-12-07" onChanged={jest.fn()} />, scheme, slider, phone);
    await settle();
    expectGreek([
      'Επαναλαμβανόμενες προπονήσεις',
      'Κάθε Τρίτη, 18:00–19:30',
      '4 επόμενες · U14 academy training',
      'Ακύρωση σειράς',
      'Νέα προπόνηση',
      'Μέρα της εβδομάδας',
      'Δευ',
      'Ώρα έναρξης',
      'Διάρκεια',
      'Εβδομάδες μπροστά',
      '26 εβδομάδες',
      'Γήπεδα',
      'Δημιουργία προπονήσεων',
      'Κάθε Δευτέρα',
    ], ['1h', '30', '2h']);
    expect(screen.getByLabelText('Σημείωση (προαιρετικό)')).toBeTruthy();
    await fireEvent.press(screen.getByText('Δημιουργία προπονήσεων'));
    expectGreek(['Διάλεξε τουλάχιστον ένα γήπεδο.'], ['1h', '30', '2h']);
  });

  it('nothing set up yet, and a load error', async () => {
    rpcReplies.venue_training_series = () => ({ data: { series: [], pitches: [] }, error: null });
    await show(<TrainingSlotsSection venue={{ id: 'v1', name: 'Nuevo Campo', base_pitches: 2 }} userId="u1" today="2026-12-07" onChanged={jest.fn()} />, 'dark', 1, 2);
    await settle();
    expectGreek(['Δεν υπάρχουν επαναλαμβανόμενες προπονήσεις ακόμα.'], ['1h', '30', '2h']);
    rpcReplies.venue_training_series = () => ({ data: null, error: { message: 'boom' } });
    await show(<TrainingSlotsSection venue={{ id: 'v2', name: 'Nuevo Campo', base_pitches: 2 }} userId="u1" today="2026-12-07" onChanged={jest.fn()} />, 'light', 2, 1);
    await settle();
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των προπονήσεων. Δοκίμασε ξανά.', 'Δοκίμασε ξανά'], ['1h', '30', '2h']);
  });
});

// ---- The venue page ---------------------------------------------------------

const venueData: VenuePageData = {
  venue: {
    id: 'v1',
    name: 'Nuevo Campo',
    city: 'Nicosia (Strovolos)',
    address: '2 Aristidou Street, Latsia',
    google_maps_link: null,
    phone: '+357 22 123456',
    website: 'nuevocampo.example.com',
    instagram: null,
    is_live: true,
  },
  bookable: true,
  cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 },
  rating: { average: 4.5, count: 12 },
  photos: [],
  amenities: [
    { kind: 'parking', note: 'free' },
    { kind: 'showers', note: null },
    { kind: 'other', note: 'Physio on Saturdays' },
  ],
  pitches: [
    { id: 'p1', name: 'Pitch 1', size: '5-a-side', formats: ['5-a-side', '6-a-side'], surface: 'Artificial grass', indoor: false, description: null, is_open: true },
  ],
  prices: [{ format: '5-a-side', hour_cents: 6000 }],
  hours: [{ weekday: 1, opens: '15:00:00', closes: '23:00:00' }],
  offers: [
    {
      id: 'o1',
      name: 'Lemonade',
      description: null,
      price_cents: 300,
      offer_text: 'Lemonade after your match',
      offer_price_cents: 250,
      photo_path: null,
      available_from: '15:00:00',
      available_to: '23:59:59',
      available_weekdays: [1, 2, 3, 4, 5],
    },
  ],
  menu: [
    {
      id: 'm1',
      name: 'Keo beer',
      category: null,
      description: null,
      price_cents: 400,
      offer_price_cents: 300,
      is_post_match_offer: true,
      offer_text: null,
      dietary_tags: null,
      photo_path: null,
      available_from: null,
      available_to: null,
      available_weekdays: null,
    },
  ],
} as unknown as VenuePageData;

function pageProps(tab: VenuePageViewProps['tab'], over: Partial<VenuePageViewProps['book']> = {}): VenuePageViewProps {
  return {
    state: { status: 'ready', data: venueData, photoUrls: {} },
    tab,
    onTabChange: jest.fn(),
    onRetry: jest.fn(),
    onBack: jest.fn(),
    onShare: jest.fn(),
    onHelp: jest.fn(),
    onDirections: jest.fn(),
    onOpenUrl: jest.fn(),
    home: {
      highlights: {
        status: 'ready',
        data: {
          topPlayers: [{ profileId: 'pl1', name: 'Andreas K', kit: null, rating: '8,3', matches: 4 }],
          results: [],
        },
      },
      onRetry: jest.fn(),
      onPlayer: jest.fn(),
      onTeam: jest.fn(),
      credit: { availableCents: 1250, canAdd: true, onAdd: jest.fn() },
    },
    book: {
      options: { status: 'ready', data: { today: '2026-11-26', window_days: 6, is_premium: false, six_on_five_available: false } },
      formats: { status: 'ready', formats: ['5-a-side', '7-a-side'], pitchCount: 2 },
      slots: {
        status: 'ready',
        slots: [
          { start: '18:00', end: '19:00', available: false, priceCents: null },
          { start: '19:00', end: '20:00', available: true, priceCents: 6000 },
        ],
      },
      pitches: null,
      selection: { day: '2026-11-26', start: null, minutes: 60, format: '5-a-side', playersPerSide: 5 },
      onSelect: jest.fn(),
      pitchKey: null,
      onPitch: jest.fn(),
      onContinue: jest.fn(),
      onRetry: jest.fn(),
      now: new Date('2026-11-26T08:00:00Z'),
      ...over,
    },
  } as VenuePageViewProps;
}

describe('The venue page', () => {
  it.each(CASES)('%s, %s: Home', async (scheme, _l, slider, phone) => {
    await show(<VenuePageView {...pageProps('home')} />, scheme, slider, phone);
    expectGreek([
      'Αρχική',
      'Κράτηση',
      'Εγκαταστάσεις',
      'Πάρκινγκ',
      'Ντους',
      '4,5 αστέρια',
      '12 βαθμολογίες',
      '5x5',
      '6x6',
      'Η πίστωσή σου εδώ',
      'Πρόσθεσε πίστωση',
      'Ωράριο λειτουργίας',
      'Δευ',
      'Κλειστό',
      'Μετά τον αγώνα',
      'Δευ–Παρ, 15:00–00:00',
      'Κορυφαίοι παίκτες',
    ]);
    // The circle actions' captions are hidden from VoiceOver; their buttons read the same words.
    for (const label of ['Οδηγίες', 'Ιστότοπος', 'Κλήση']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByLabelText('Ρώτα το Futty AI')).toBeTruthy();
    expect(screen.getByLabelText('Κοινοποίηση')).toBeTruthy();
    expect(screen.getByLabelText('Βαθμολογία 4,5 στα 5')).toBeTruthy();
    expect(screen.getByLabelText('Πίσω')).toBeTruthy();
    expect(screen.getByLabelText('Δευ, 15:00–23:00')).toBeTruthy();
    expect(screen.getByLabelText('Πάρκινγκ, free')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: Book, with a time and its pitches', async (scheme, _l, slider, phone) => {
    await show(
      <VenuePageView
        {...pageProps('book', {
          selection: { day: '2026-11-26', start: '19:00', minutes: 60, format: '5-a-side', playersPerSide: 5 },
          pitches: {
            status: 'ready',
            data: [{ pitch_ids: ['p2'], label: 'Pitch 2', kind: 'pitch', surface: 'Artificial grass', indoor: false, price_cents: 6000 }],
          },
        })}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Μορφή', '5x5', '7x7', 'Ημέρα', 'Ώρα · 60 λεπτά', 'Γήπεδο', 'Συνέχεια']);
    expect(screen.getByLabelText('18:00, κλεισμένη')).toBeTruthy();
    expectShown('Pitch 2 · 5x5');
  });

  it('Book: a closed day, no times, a load error and not taking bookings', async () => {
    await show(<VenuePageView {...pageProps('book', { slots: { status: 'closed' } })} />, 'light', 1, 1);
    expectGreek(['Κλειστό αυτή τη μέρα. Διάλεξε άλλη μέρα.']);
    await show(<VenuePageView {...pageProps('book', { options: { status: 'error', message: 'boom' } })} />, 'dark', 2, 1);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των ωρών. Δοκίμασε ξανά.', 'Δοκίμασε ξανά']);
    const closed = { ...pageProps('book'), state: { status: 'ready' as const, data: { ...venueData, bookable: false }, photoUrls: {} } };
    await show(<VenuePageView {...closed} />, 'light', 1, 2);
    expectGreek(['Δεν δέχεται κρατήσεις ακόμα']);
  });

  it.each(CASES)('%s, %s: Facilities', async (scheme, _l, slider, phone) => {
    await show(<VenuePageView {...pageProps('facilities')} />, scheme, slider, phone);
    expectGreek(['Φαγητό και ποτό', 'Προβολή όλων', 'Γήπεδα', 'Μετά τον αγώνα']);
    expectShown('5x5 · 6x6 · Artificial grass · Εξωτερικό');
    expect(screen.getByLabelText('κανονικά ' + eur('4,00'))).toBeTruthy();
  });

  it('not on Futty, and a load error', async () => {
    await show(<VenuePageView {...pageProps('home')} state={{ status: 'not_found' }} />, 'light', 1, 1);
    expectGreek(['Αυτό το γήπεδο δεν είναι στο Futty', 'Πίσω']);
    await show(<VenuePageView {...pageProps('home')} state={{ status: 'error', message: 'x' }} />, 'dark', 1, 2);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση αυτού του γηπέδου.', 'Δοκίμασε ξανά']);
  });
});

describe('Titles', () => {
  it.each([
    [VenuePitchesScreen, 'Γήπεδα'],
    [VenuePricesScreen, 'Τιμές'],
    [VenueHoursScreen, 'Ωράριο λειτουργίας'],
    [VenueClosuresScreen, 'Κλειστές ημέρες'],
    [VenueMenuScreen, 'Φαγητό και ποτό'],
    [VenueAmenitiesScreen, 'Παροχές'],
    [VenuePhotosScreen, 'Φωτογραφίες'],
    [VenueContactScreen, 'Επικοινωνία'],
  ])('%#: a setup screen’s title matches its row on the dashboard', async (Screen, greek) => {
    await show(<Screen />, 'light', 2, 1);
    expect(screen.getByText(greek)).toBeTruthy();
    expectNotCut(greek);
    expect(englishLeft()).toEqual([]);
  });

  it('Played venues', async () => {
    await show(<VenueMyVenuesScreen />, 'dark', 1, 2);
    expect(title()).toBe('Γήπεδα που έπαιξες');
  });

  it('English stays word for word', async () => {
    mockLanguage = 'en';
    await i18n.changeLanguage('en');
    await show(<VenuePitchesScreen />, 'light', 1, 1);
    expect(screen.getByText('Pitches')).toBeTruthy();
    await show(<VenueMyVenuesScreen />, 'light', 1, 1);
    expect(title()).toBe('Played venues');
  });
});
