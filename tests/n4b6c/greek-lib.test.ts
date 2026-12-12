// N4b-6c: the venue setup and venue page libraries on a Greek phone. Every
// refusal, label, day name, hour, price line, pitch line, amenity and menu
// group reads in Greek; every key a library builds from a list exists in
// both words files; and English stays word for word (each library's own
// tests in lib/ pin the English too).
import { describeTrainingError, TRAINING_ERRORS } from '@/components/venue/training-slots-section';
import { i18n } from '@/lib/i18n';
import { venueLoadError } from '@/lib/use-owned-venue';
import { setupSteps } from '@/lib/venue-checklist';
import { CONTACT_ERRORS, contactError } from '@/lib/venue-contact';
import { fetchVenueExtras } from '@/lib/venue-extras';
import { fetchVenueHighlights } from '@/lib/venue-highlights';
import { distanceLabel } from '@/lib/venue-location';
import { amenityLabel, describeMediaError, MEDIA_ERRORS, photoPermissionText } from '@/lib/venue-media';
import {
  AMENITIES,
  groupMenu,
  offerWhen,
  openingHours,
  pitchLine,
  pitchSummary,
  weekdayName,
  weekdaysLabel,
  type AmenityKind,
  type VenuePageData,
} from '@/lib/venue-page';
import {
  closureLabel,
  describeSetupError,
  hoursLabel,
  newPricesNote,
  notifyWarning,
  priceSummary,
  SETUP_ERRORS,
  WEEKDAYS,
} from '@/lib/venue-setup';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: null, error: { message: 'boom' } }) }) }),
  },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: {} }));
jest.mock('expo-location', () => ({}));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flat(value, full) };
  }, {});
const EN = flat(en as Tree);
const EL = flat(el as Tree);

const NBSP = '\u00a0';
const eur = (text: string) => `${text}${NBSP}€`;
/** Latin words left in a Greek line, once the names and codes it may hold are taken out. */
const latin = (text: string, allowed: string[] = []) =>
  allowed.reduce((rest, piece) => rest.split(piece).join(' '), text).match(/[A-Za-z]{2,}/g) ?? [];

const pitch = (over: Partial<VenuePageData['pitches'][number]> = {}): VenuePageData['pitches'][number] => ({
  id: 'p1',
  name: 'Pitch 1',
  size: '5-a-side',
  formats: ['5-a-side', '6-a-side'],
  surface: '3G',
  indoor: true,
  description: null,
  is_open: false,
  ...over,
});

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('every key a library builds from a list exists in both languages', () => {
  it.each([
    ['venueSetup.errors', SETUP_ERRORS],
    ['venueSetup.media.errors', MEDIA_ERRORS],
    ['venueSetup.contact.errors', CONTACT_ERRORS],
    ['venueSetup.training.errors', TRAINING_ERRORS],
  ])('%s', (group, map) => {
    const keys = Object.values(map).map((key) => `${group}.${key}`);
    expect(keys.filter((key) => !(key in EN) || !(key in EL))).toEqual([]);
  });

  it('every amenity and every format the venue page names', () => {
    const kinds = Object.keys(AMENITIES).map((kind) => `venuePage.amenities.${kind}`);
    expect(kinds.filter((key) => !(key in EN) || !(key in EL))).toEqual([]);
    expect(['5', '6', '7', '9', '11'].filter((size) => !(`venueToday.formats.${size}` in EL))).toEqual([]);
  });
});

describe('setup refusals and lines in Greek', () => {
  it('each setup refusal is Greek; an unknown code falls back to 6a’s generic line', () => {
    for (const code of Object.keys(SETUP_ERRORS)) expect(latin(describeSetupError(code))).toEqual([]);
    expect(describeSetupError('invalid_price')).toBe(`Κάθε τιμή πρέπει να είναι πάνω από ${eur('0')}.`);
    expect(describeSetupError('pitch_name_taken')).toBe('Άλλο γήπεδο έχει ήδη αυτό το όνομα.');
    expect(describeSetupError('invalid_hours')).toBe(
      'Σε κάθε ανοιχτή μέρα, η ώρα κλεισίματος πρέπει να είναι μετά την ώρα ανοίγματος.',
    );
    expect(describeSetupError('day_in_past')).toBe('Αυτές οι κλειστές ημέρες έχουν ήδη περάσει.');
    expect(describeSetupError('closure_not_found')).toBe('Αυτές οι κλειστές ημέρες δεν υπάρχουν πια.');
    expect(describeSetupError('pitch_has_future_bookings')).toBe(
      'Υπάρχουν προγραμματισμένοι αγώνες, οπότε το μέγεθος και οι μορφές δεν μπορούν να αλλάξουν.',
    );
    expect(describeSetupError('something_new')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });

  it('the rules lines keep their meaning', () => {
    expect(notifyWarning()).toBe('Οι αγώνες με κράτηση εκείνη την ώρα γίνονται κανονικά· οι παίκτες τους ενημερώνονται.');
    expect(newPricesNote()).toBe('Οι νέες τιμές ισχύουν μόνο για νέες κρατήσεις.');
  });

  it('hours, closures and the price an hour', () => {
    expect(hoursLabel({ weekday: 6, opens: '09:00', closes: '24:00' })).toBe('09:00–μεσάνυχτα');
    expect(hoursLabel(undefined)).toBe('Κλειστό');
    expect(closureLabel({ id: 'c', starts_on: '2026-12-24', ends_on: '2026-12-26', reason: null })).toBe(
      'Πεμ 24 Δεκ 2026 – Σαβ 26 Δεκ 2026',
    );
    expect(priceSummary({ format: '5-a-side', price_cents: 5000 })).toBe(`${eur('50,00')} την ώρα`);
  });

  it('the week’s day names are Greek, read when shown', async () => {
    expect(WEEKDAYS.map((d) => d.long)).toEqual(['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή']);
    expect(WEEKDAYS.map((d) => d.short)).toEqual(['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ']);
    mockLanguage = 'en';
    await i18n.changeLanguage('en');
    expect(WEEKDAYS.map((d) => d.short)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayName(7, 'long')).toBe('Sunday');
  });

  it('the setup card’s steps', () => {
    const all = { photos: false, amenities: true, menu: false, hours: true, contact: false, pitches: true, prices: false, complete: false };
    expect(setupSteps(all).map((s) => s.label)).toEqual([
      'Φωτογραφίες',
      'Παροχές',
      'Φαγητό και ποτό',
      'Ωράριο λειτουργίας',
      'Τηλέφωνο και ιστότοπος',
      'Γήπεδα',
      'Τιμές',
    ]);
  });

  it('contact, media and training refusals', () => {
    for (const code of Object.keys(CONTACT_ERRORS)) expect(latin(contactError(code), ['Google', 'Maps', 'email'])).toEqual([]);
    expect(contactError('something_else')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    for (const code of Object.keys(MEDIA_ERRORS)) expect(latin(describeMediaError(code))).toEqual([]);
    expect(describeMediaError('invalid_offer_price')).toBe(
      `Η τιμή προσφοράς πρέπει να είναι πάνω από ${eur('0')} και κάτω από την κανονική.`,
    );
    for (const code of Object.keys(TRAINING_ERRORS)) expect(latin(describeTrainingError(code))).toEqual([]);
    expect(photoPermissionText()).toBe('Οι φωτογραφίες είναι δικές μας και το Futty μπορεί να τις δείχνει στην εφαρμογή.');
    expect(amenityLabel('other')).toBe('Άλλο');
    expect(amenityLabel('changing_rooms')).toBe('Αποδυτήρια');
  });

  it('load errors say «Δεν ήταν δυνατή η φόρτωση …»', async () => {
    expect(venueLoadError()).toBe('Δεν ήταν δυνατή η φόρτωση του γηπέδου σου. Δοκίμασε ξανά.');
    await expect(fetchVenueHighlights('v1')).rejects.toThrow('Δεν ήταν δυνατή η φόρτωση αυτού του γηπέδου. Δοκίμασε ξανά.');
    await expect(fetchVenueExtras('v1')).rejects.toThrow('Δεν ήταν δυνατή η φόρτωση αυτού του γηπέδου. Δοκίμασε ξανά.');
  });
});

describe('the venue page’s lines in Greek', () => {
  it('a pitch: «5x5», the surface as typed, indoor or outdoor, closed', () => {
    expect(pitchLine(pitch())).toBe('5x5 · 6x6 · 3G · Εσωτερικό · Κλειστό');
    expect(pitchSummary(pitch({ indoor: false }))).toBe('5x5 · 3G · Εξωτερικό');
  });

  it('days, hours and an offer’s window', () => {
    expect(weekdaysLabel([1, 2, 3, 4, 5])).toBe('Δευ–Παρ');
    expect(weekdaysLabel([6, 7])).toBe('Σαβ, Κυρ');
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6, 7])).toBe('Κάθε μέρα');
    expect(offerWhen({ available_from: '17:00:00', available_to: '23:59:59', available_weekdays: [1, 2, 3, 4, 5] })).toBe(
      'Δευ–Παρ, 17:00–00:00',
    );
    expect(openingHours([{ weekday: 1, opens: '15:00:00', closes: '23:00:00' }]).slice(0, 2)).toEqual([
      { day: 'Δευ', hours: '15:00–23:00' },
      { day: 'Τρι', hours: 'Κλειστό' },
    ]);
  });

  it('amenities, the menu’s last group and the distance', () => {
    const names = (Object.keys(AMENITIES) as AmenityKind[]).map((kind) => AMENITIES[kind].label);
    expect(names.flatMap((name) => latin(name, ['Wi-Fi']))).toEqual([]);
    expect(AMENITIES.bibs.label).toBe('Σαλιάρες');
    expect(AMENITIES.other.label).toBe('Περισσότερα');
    expect(groupMenu([{ category: 'Drinks' }, { category: null }]).map((g) => g.title)).toEqual(['Drinks', 'Άλλα']);
    expect(distanceLabel(3.4)).toBe('3 χλμ');
  });

  it('English is unchanged', async () => {
    mockLanguage = 'en';
    await i18n.changeLanguage('en');
    expect(pitchLine(pitch())).toBe('5-a-side · 6-a-side · 3G · Indoor · Closed');
    expect(weekdaysLabel([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(AMENITIES.cafe_or_bar.label).toBe('Café or bar');
    expect(priceSummary({ format: '5-a-side', price_cents: 5000 })).toBe('€50.00 an hour');
    expect(hoursLabel({ weekday: 6, opens: '09:00', closes: '24:00' })).toBe('09:00–midnight');
    expect(distanceLabel(62.7)).toBe('63 km');
  });
});
