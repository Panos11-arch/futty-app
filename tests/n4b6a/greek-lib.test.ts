// N4b-6a: the venue day board's own words, from lib/venue-today, lib/weather
// and lib/post-match-offers, on a Greek phone. Every amount is the fixture's
// (the server's), only formatted the Greek way ("45,50 €", N4b decision A).
// English is pinned word for word by lib/venue-today.test.ts,
// lib/weather.test.ts, lib/weather-s17.test.ts and lib/post-match-offers.test.ts.
import { i18n } from '@/lib/i18n';
import { describeOfferError, offerPrices } from '@/lib/post-match-offers';
import {
  appClashSummary,
  attendanceLabel,
  blockFeeLine,
  bookingSummary,
  bookingTitle,
  clashTitle,
  counterClashSummary,
  counterRefundLine,
  dayTitle,
  describeAttendanceError,
  describeVenueError,
  describeVenuePlayerError,
  formatLabel,
  joinedOf,
  kindLabel,
  markLabel,
  noShowsCaption,
  paidMethodLabel,
  playerRequestFacts,
  rosterStateLabel,
  venuePlayerStateLabel,
  venueQuoteWords,
} from '@/lib/venue-today';
import {
  appBooking,
  appClash,
  appRoster,
  blockClashes,
  counterClash,
  dayBoard,
  phoneBooking,
  rosterPlayer,
  venueQuote,
  walkIn,
} from '@/lib/venue-today.fixtures';
import {
  bannerText,
  conditionWords,
  detailLine,
  forecastLines,
  headline,
  outOfRangeText,
  OUT_OF_RANGE_TEXT,
  warningWords,
} from '@/lib/weather';
import { CALM_FORECAST, forecastWith } from '@/lib/weather.fixtures';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const NBSP = ' ';
const latin = (text: string) => text.match(/[A-Za-z]{2,}/g) ?? [];

beforeEach(async () => {
  await i18n.changeLanguage('el');
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('the day board in Greek', () => {
  it('kinds, titles and summaries, with the server’s counts and amounts', () => {
    expect(kindLabel(walkIn())).toBe('Επί τόπου');
    expect(kindLabel(phoneBooking())).toBe('Τηλέφωνο');
    expect(kindLabel(appBooking())).toBe('Εφαρμογή');
    expect(kindLabel(appBooking({ kind: 'owner_block' }))).toBe('Προπόνηση');
    expect(bookingTitle(appBooking({ booker_name: null }))).toBe('Κράτηση μέσω εφαρμογής');
    expect(bookingSummary(appBooking())).toBe('Συμμετέχουν 7 από 10 · 1 χωρίς πληρωμή · 2 σε μετρητά προς επιβεβαίωση');
    expect(bookingSummary(walkIn())).toBe(`Πληρώθηκε με μετρητά · 45,50${NBSP}€`);
    expect(bookingSummary(phoneBooking())).toBe(`Δεν πληρώθηκε · 50,00${NBSP}€`);
    expect(bookingSummary(walkIn({ charged_cents: 0 }))).toBe('Δωρεάν');
    expect(paidMethodLabel('card')).toBe('Πληρώθηκε με κάρτα');
  });

  it('how many are in: one and many, and 0 reads as many (Anghelo, review of #426)', () => {
    expect(joinedOf(1, 10)).toBe('Συμμετέχει 1 από 10');
    expect(joinedOf(2, 10)).toBe('Συμμετέχουν 2 από 10');
    expect(joinedOf(0, 10)).toBe('Συμμετέχουν 0 από 10');
  });

  it('pitch formats read 5x5, 7x7; a format it doesn’t know shows as the server sent it (Dimitris, 8 December)', () => {
    expect(formatLabel('5-a-side')).toBe('5x5');
    expect(formatLabel('7-a-side')).toBe('7x7');
    expect(formatLabel('11-a-side')).toBe('11x11');
    expect(formatLabel('futsal')).toBe('futsal');
  });

  it('plurals, one and many (Greek has its own forms)', () => {
    expect(playerRequestFacts({ players: 1, players_added: 1 })).toEqual(['1 άτομο', '1 προστέθηκε']);
    expect(playerRequestFacts({ players: 2, players_added: 2 })).toEqual(['2 άτομα', '2 προστέθηκαν']);
    expect(noShowsCaption(1)).toBe('1 απουσία εδώ');
    expect(noShowsCaption(3)).toBe('3 απουσίες εδώ');
  });

  it('the roster’s states and attendance', () => {
    expect(rosterStateLabel('cash').label).toBe('Μετρητά, δεν πληρώθηκαν ακόμα');
    expect(venuePlayerStateLabel('accepted').label).toBe('Έγινε δεκτή');
    expect(rosterStateLabel('covered').label).toBe('Πληρώθηκε από το άτομο που έκανε την κράτηση');
    expect(venuePlayerStateLabel('lapsed').label).toBe('Χωρίς απάντηση πριν από την έναρξη');
    // Retest 14 December: short, the label already says «Παρουσία».
    expect(attendanceLabel('checked_in', 'venue')?.label).toBe('Ήρθε');
    expect(attendanceLabel('checked_in', 'captain')?.label).toBe('Ήρθε');
    expect(attendanceLabel('not_yet', null)?.label).toBe('Όχι ακόμα');
    expect(attendanceLabel('missing', null)?.label).toBe('Δεν ήρθε');
    expect(attendanceLabel('no_show', null)?.label).toBe('Απουσία');
  });

  it('blocks and flags: the whole day, every pitch, a named pitch', () => {
    const board = dayBoard();
    expect(markLabel(board, { pitch_id: null, starts_at: null, ends_at: null })).toBe('Όλα τα γήπεδα · Όλη την ημέρα');
    expect(markLabel(board, { pitch_id: 'p1', starts_at: '19:00:00', ends_at: '20:30:00' })).toBe('Pitch 1 · 19:00–20:30');
    expect(markLabel(board, { pitch_id: 'gone', starts_at: null, ends_at: null })).toBe('Ένα γήπεδο · Όλη την ημέρα');
  });

  it('a day: Σήμερα, Αύριο, otherwise a Greek short date', () => {
    expect(dayTitle('2026-12-12', '2026-12-12')).toBe('Σήμερα');
    expect(dayTitle('2026-12-13', '2026-12-12')).toBe('Αύριο');
    expect(latin(dayTitle('2026-12-20', '2026-12-12'))).toEqual([]);
  });

  it('the clash sheet’s lines, with the server’s amounts', () => {
    expect(appClashSummary(appClash())).toMatch(/^Συμμετέχουν 7 από 10 · 1 χωρίς πληρωμή · Πληρώνει κάθε άτομο$/);
    expect(appClashSummary(appClash({ payment_mode: 'gipedo_pano' }))).toMatch(/Πληρώνουν οι χαμένοι$/);
    expect(counterClashSummary(counterClash({ source: 'walk_in', phone: null, paid: true, refund_cents: 4500 }))).toBe(`Επί τόπου · Πληρώθηκαν 45,00${NBSP}€`);
    expect(clashTitle(counterClash({ contact_name: null, source: 'phone' }))).toBe('Τηλέφωνο');
    expect(blockFeeLine(blockClashes({ venue_stripe_fee_cents: 125 }))).toBe(`Χρεώσεις Stripe για αυτές τις πληρωμές: 1,25${NBSP}€`);
    expect(counterRefundLine(4500)).toBe(`Πλήρωσαν 45,00${NBSP}€ στο ταμείο — επέστρεψέ τα.`);
  });

  it('the venue’s cancel quote: every player’s money, the server’s amounts, a player with no name', () => {
    const roster = appRoster({ players: [rosterPlayer({ profile_id: 'u1', name: 'Νίκος' })] });
    const words = venueQuoteWords(venueQuote(), roster);
    expect(words[0]).toBe('Η κράτηση ακυρώνεται και τα γήπεδα ελευθερώνονται. Ενημερώνονται όλοι οι παίκτες.');
    for (const line of words) expect(latin(line).filter((w) => w !== 'Stripe')).toEqual([]);
    const nameless = venueQuoteWords(venueQuote(), appRoster({ players: [] }));
    expect(nameless.some((line) => line.startsWith('Ένα άτομο: '))).toBe(true);
  });

  it('every refusal in Greek, with the same refusal for codes that read the same', () => {
    expect(describeVenueError('slot_full')).toBe('Το γήπεδο είναι πιασμένο τότε. Διάλεξε άλλη ώρα ή γήπεδο.');
    expect(describeVenueError('invalid_amount')).toBe(`Γράψε τιμή 0,00${NBSP}€ ή μεγαλύτερη.`);
    expect(describeVenueError('too_late_to_cancel')).toBe(describeVenueError('game_started'));
    expect(describeVenueError('game_started')).toBe('Ο αγώνας έχει ξεκινήσει, οπότε δεν μπορεί να ακυρωθεί.');
    expect(describeVenueError('slot_blocked')).toBe('Το γήπεδο είναι αποκλεισμένο τότε. Πάτησε «Άρση αποκλεισμού» ή διάλεξε άλλη ώρα.');
    expect(describeVenueError('venue_closed')).toBe('Το γήπεδο είναι κλειστό εκείνη την ημέρα.');
    expect(describeAttendanceError('not_venue_check_in')).toBe('Την άφιξη τη σημείωσε ο/η αρχηγός. Δεν μπορεί να αναιρεθεί εδώ.');
    expect(describeVenueError('something_new')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(describeVenueError('ui.errors.tryAgain')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(describeVenuePlayerError('counter_booking')).toBe('Μπορείς να προτείνεις άτομο μόνο σε κράτηση μέσω εφαρμογής.');
    expect(describeVenuePlayerError('slot_full')).toBe(describeVenueError('slot_full'));
    expect(describeAttendanceError('check_in_closed')).toBe('Η σήμανση άφιξης για αυτόν τον αγώνα έκλεισε.');
    expect(describeAttendanceError('not_checked_in')).toBe('Δεν έχει σημειωθεί άφιξη για αυτό το άτομο.');
    const codes = [
      'slot_blocked', 'outside_opening_hours', 'venue_closed', 'slot_ended', 'price_required', 'name_required',
      'not_venue_staff', 'match_not_over', 'already_collected', 'already_cancelled', 'invalid_time_range',
      'already_paid', 'not_cash', 'share_not_active', 'day_in_past', 'flag_not_found', 'clashes_changed',
      'legacy_booking', 'pitch_blocked', 'invalid_pitches', 'not_found',
    ];
    for (const code of codes) expect(latin(describeVenueError(code))).toEqual([]);
  });
});

describe('the weather in Greek', () => {
  const wet = { ...CALM_FORECAST, rain_chance_pct: 70, rain_mm: 2.4, wind_kmh: 35, thunderstorm: true, condition: 'MostlyCloudy' };

  it('the strip’s lines: a decimal comma, Greek units, Apple’s condition in Greek', () => {
    expect(forecastLines(wet)[0]).toBe('Βροχή 70% · 2,4 χλστ.');
    expect(detailLine(wet)).toBe('Βροχή 70% · 2,4 χλστ. · Άνεμος 35 χλμ/ώ · Καταιγίδες');
    expect(headline(wet, '20:00')).toMatch(/ · Κυρίως συννεφιά στις 20:00$/);
    expect(conditionWords('Clear')).toBe('Καθαρός ουρανός');
    // A code Futty has no Greek for is left out rather than shown in English (my call).
    expect(conditionWords('SomethingNew')).toBeNull();
    expect(headline({ ...wet, condition: 'SomethingNew' }, '20:00')).toMatch(/στις 20:00$/);
  });

  it('the banner and the nudge’s warnings', () => {
    expect(bannerText(forecastWith(['wind']))).toBe('Πρόγνωση για δυνατό αέρα. Το γήπεδο μπορεί να ακυρώσει αυτή την κράτηση.');
    expect(warningWords({ ...wet, warnings: ['heavy_rain', 'wind'] })).toBe('Δυνατή βροχή, άνεμος 35 χλμ/ώ');
    expect(outOfRangeText()).toBe('Η πρόγνωση θα είναι διαθέσιμη πιο κοντά στην ημερομηνία');
    // The exported constant stays the English line (lib/weather.test.ts).
    expect(OUT_OF_RANGE_TEXT).toBe('Forecast available closer to the date');
  });
});

describe('post-match offers in Greek (also on the match screen, N4b-5a reuses these keys)', () => {
  it('refusals and prices', () => {
    expect(describeOfferError({ message: 'code_expired' })).toBe(
      'Ο κωδικός έληξε. Οι κωδικοί ισχύουν έως τα μεσάνυχτα της ημέρας του αγώνα.',
    );
    expect(describeOfferError({ message: 'anything' })).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(offerPrices({ price_cents: 500, offer_price_cents: 350 })).toEqual({ now: `3,50${NBSP}€`, was: `5,00${NBSP}€` });
  });
});

describe('how many are in, in English: word for word as before', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('one, many and 0 read the same', () => {
    expect(joinedOf(1, 10)).toBe('1 of 10 in');
    expect(joinedOf(2, 10)).toBe('2 of 10 in');
    expect(joinedOf(0, 10)).toBe('0 of 10 in');
  });
});
