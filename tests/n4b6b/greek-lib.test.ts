// N4b-6b: the venue money and customer screens' own words, from
// lib/venue-money, lib/payouts, lib/revenue-export and lib/venue-insights,
// on a Greek phone. Every amount is the fixture's (the server's), only
// formatted the Greek way ("6,80 €", N4b decision A). English is pinned word
// for word by lib/venue-money.test.ts, lib/payouts.test.ts,
// lib/revenue-export.test.ts and lib/venue-insights.test.ts.
import { i18n } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  accountWords,
  balanceWords,
  beforePayoutsWords,
  bookingMoneyLines,
  appFeeLine,
  describePayoutError,
  payoutRowWords,
  payoutStatus,
  purchaseMoneyLines,
  type PayoutsOverview,
} from '@/lib/payouts';
import { bookingMoney, overview } from '@/lib/payouts.fixtures';
import { exportPayoutsCsv, exportRevenueCsv } from '@/lib/revenue-export';
import {
  byDayLabel,
  byHourLabel,
  dayName,
  insightsError,
  pointsChange,
  shortDay,
  spokenChange,
  weekLabel,
} from '@/lib/venue-insights';
import { weeklyKpis } from '@/lib/venue-insights.fixtures';
import {
  appFeeSummary,
  bookingSourceLabel,
  bookingStatusLabel,
  checkRange,
  debtReasonLabel,
  describeMoneyError,
  formatDay,
  noShowsLine,
  periodLabel,
  revenueSourceLabel,
  shareStatusLabel,
} from '@/lib/venue-money';
import { revenueExport, revenueScreenMatchingExport } from '@/lib/venue-money.fixtures';
import { dayDatePill, dayTitle } from '@/lib/venue-today';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri = 'file:///cache/x.csv';
    create() {}
    write() {
      throw new Error('disk full');
    }
  },
}));
let mockSharing = true;
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => Promise.resolve(mockSharing),
  shareAsync: jest.fn(() => Promise.resolve()),
}));

const NBSP = ' ';
const eur = (text: string) => `${text}${NBSP}€`;

beforeEach(async () => {
  await i18n.changeLanguage('el');
  mockSharing = true;
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('lib/venue-money in Greek', () => {
  it('days and periods, in Cyprus dates', () => {
    expect(formatDay('2026-11-17')).toBe('Τρί 17 Νοε 2026');
    expect(periodLabel('day', '2026-11-17', '2026-11-17', '2026-11-17')).toBe('Σήμερα');
    expect(periodLabel('day', '2026-11-16', '2026-11-16', '2026-11-17')).toBe('Χθες');
    expect(periodLabel('week', '2026-11-16', '2026-11-22', '2026-11-17')).toBe('Δευ 16 Νοε 2026 – Κυρ 22 Νοε 2026');
    expect(periodLabel('month', '2026-11-01', '2026-11-30', '2026-11-17')).toBe('Νοέμβριος 2026');
  });

  it('sources, statuses, debt reasons and a share’s state', () => {
    expect(['app_card', 'app_cash', 'walk_in', 'phone'].map((s) => revenueSourceLabel(s as 'app_card'))).toEqual([
      'Κάρτα μέσω εφαρμογής',
      'Μετρητά μέσω εφαρμογής',
      'Επί τόπου',
      'Τηλέφωνο',
    ]);
    expect(bookingSourceLabel('app')).toBe('Εφαρμογή');
    expect(bookingStatusLabel('pending_payment')).toBe('Αναμονή πληρωμής');
    expect(bookingStatusLabel('confirmed')).toBe('Επιβεβαιωμένη');
    expect(bookingStatusLabel('cancelled')).toBe('Ακυρωμένη');
    expect(debtReasonLabel('cash_unpaid')).toBe('Δεν πληρώθηκαν τα μετρητά');
    expect(debtReasonLabel('cancellation_fee')).toBe('Χρέωση ακύρωσης');
    expect(debtReasonLabel('gipedo_hold_expired')).toBe('Έληξε η δέσμευση για «Πληρώνουν οι χαμένοι»');
    expect(debtReasonLabel('something_new')).toBe('Απλήρωτο');
    expect(shareStatusLabel('covered')).toBe('το πλήρωσε το άτομο που έκανε την κράτηση');
    expect(shareStatusLabel('cancelled')).toBe('αποχώρησε');
    expect(shareStatusLabel('a_new_state')).toBe('a_new_state');
    expect(noShowsLine(1)).toBe('Απουσίες εδώ: 1');
    expect(noShowsLine(3)).toBe('Απουσίες εδώ: 3');
  });

  it('Futty’s fee for the period, the server’s amount as it is', () => {
    expect(appFeeSummary({ cents: 50, players: 10 })).toEqual({ label: 'Χρέωση Futty · 10 άτομα', amount: eur('-0,50') });
    expect(appFeeSummary({ cents: 5, players: 1 })).toEqual({ label: 'Χρέωση Futty · 1 άτομο', amount: eur('-0,05') });
  });

  it('refusals, staff can act on', () => {
    expect(describeMoneyError('range_too_long')).toBe('Διάλεξε διάστημα έως 31 ημέρες.');
    expect(checkRange('2026-11-20', '2026-11-19')).toBe('Διάλεξε ημερομηνία λήξης ίδια ή μετά την ημερομηνία έναρξης.');
    expect(describeMoneyError('debt_settled')).toBe('Αυτή η οφειλή έχει ήδη εξοφληθεί.');
    expect(describeMoneyError('debt_not_found')).toBe('Αυτή η οφειλή δεν υπάρχει πια.');
    expect(describeMoneyError('customer_not_found')).toBe('Αυτό το άτομο δεν είναι στους πελάτες σου.');
    expect(describeMoneyError('revenue_changed')).toBe('Τα έσοδα άλλαξαν. Έλεγξε τα νέα σύνολα και κάνε ξανά εξαγωγή.');
    // Anything else reads as the dashboard's other refusals do (N4b-6a).
    expect(describeMoneyError('something')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });
});

describe('lib/payouts in Greek', () => {
  it('the Stripe account in plain words, with the one thing to do', () => {
    const account = (status: PayoutsOverview['account']['status'], requirements_due = 0, venue_live = true) =>
      accountWords({ status, venue_live, requirements_due }, '2026-11-01T00:00:00Z');
    expect(account('not_started')).toMatchObject({ title: 'Ρύθμιση εκκαθαρίσεων', action: { label: 'Ρύθμισε εκκαθαρίσεις' } });
    expect(account('not_started').body).toContain('στέλνει τα χρήματα από τις κρατήσεις σου στην τράπεζά σου μέσω Stripe');
    expect(account('in_progress').action?.label).toBe('Ολοκλήρωσε τη ρύθμιση');
    expect(account('needs_information', 1).body).toBe('Το Stripe χρειάζεται ένα ακόμα στοιχείο για να σου στείλει χρήματα.');
    expect(account('needs_information', 3).body).toBe('Το Stripe χρειάζεται 3 ακόμα στοιχεία για να σου στείλει χρήματα.');
    expect(account('disconnected')).toMatchObject({ title: 'Οι εκκαθαρίσεις αποσυνδέθηκαν', action: null });
    expect(account('ready')).toMatchObject({ title: 'Οι εκκαθαρίσεις είναι ενεργές', action: { label: 'Άνοιξε τον πίνακα ελέγχου Stripe' } });
    // Panos, 9 December: «εκκαθάριση» only for payouts; card payments «ολοκληρώνονται».
    expect(account('ready').body).toBe(
      'Τα χρήματα κάθε κράτησης στέλνονται στον λογαριασμό σου στο Stripe μόλις οριστικοποιηθούν, μετά την είσπραξη του αγώνα, και αφού ολοκληρωθούν στο Stripe οι πληρωμές των παικτών με κάρτα. Μετά το Stripe τα καταθέτει στην τράπεζά σου.',
    );
    expect(account('ready', 0, false).title).toBe('Οι εκκαθαρίσεις ξεκινούν όταν το γήπεδό σου είναι ενεργό');
  });

  it('the money not sent yet, with the server’s amounts', () => {
    expect(
      balanceWords(
        overview({ sending_cents: 5895, waiting_for_balance_cents: 1000, ready_cents: 6000, owed_to_futty_cents: 105 }),
      ),
    ).toEqual([
      `${eur('58,95')} στέλνονται στον λογαριασμό σου στο Stripe.`,
      `Από αυτά, ${eur('10,00')} περιμένουν να ολοκληρωθούν στο Stripe οι πληρωμές των παικτών με κάρτα. Στέλνονται μόλις γίνει αυτό.`,
      `${eur('60,00')} μπαίνουν στην επόμενη εκκαθάρισή σου, μόλις ολοκληρωθούν στο Stripe οι πληρωμές των παικτών με κάρτα.`,
      `Χρωστάς στο Futty ${eur('1,05')} (για παράδειγμα τη χρέωση Stripe για μια κράτηση που ακύρωσες). Αφαιρείται από την επόμενη εκκαθάρισή σου.`,
    ]);
    expect(balanceWords(overview({ ready_cents: 6000, can_receive: false }))).toEqual([
      `${eur('60,00')} περιμένουν να ξεκινήσουν οι εκκαθαρίσεις στο γήπεδό σου.`,
    ]);
  });

  it('payouts and their states', () => {
    expect(payoutStatus('pending').words).toBe('Αποστέλλεται');
    expect(payoutStatus('pending', true).words).toBe('Αναμονή ολοκλήρωσης πληρωμών με κάρτα');
    expect(payoutStatus('sent').words).toBe('Στάλθηκε στο Stripe');
    expect(payoutStatus('reversed').words).toBe('Αντιλογίστηκε');
    const [two, one] = overview().payouts;
    expect(payoutRowWords(two)).toEqual({
      title: two.label,
      subtitle: 'Τρί 17 Νοε, 23:05 · και 1 προηγούμενη κράτηση',
      amount: eur('58,95'),
    });
    expect(payoutRowWords({ ...two, bookings: 3 }).subtitle).toBe('Τρί 17 Νοε, 23:05 · και 2 προηγούμενες κρατήσεις');
    expect(payoutRowWords(one).subtitle).toBe('Δευ 16 Νοε, 22:00');
    expect(beforePayoutsWords({ booking_id: 'b9', label: 'Old', venue_cents: 4000 })).toEqual({
      title: 'Old',
      subtitle: 'Πριν από τις εκκαθαρίσεις Futty: δεν στάλθηκε μέσω Futty',
      amount: eur('40,00'),
    });
    expect(
      beforePayoutsWords({
        booking_id: 'b9', label: 'Nuevo Campo on Friday 4 Dec at 20:00', venue_cents: 4000,
        booking_day: '2026-12-04', start_time: '20:00:00', venue_name: 'Nuevo Campo',
      }).title,
    ).toBe('Nuevo Campo · Παρ 4 Δεκ · 20:00');
  });

  it('what one booking paid, line by line, as the server sent it', () => {
    expect(appFeeLine(bookingMoney())).toEqual([{ label: `Χρέωση Futty · 10 άτομα × ${eur('0,05')}`, amount: eur('-0,50') }]);
    expect(bookingMoneyLines(bookingMoney({ refunded_cents: 100, owed_to_futty_cents: 20, paid_at_venue_cents: 600, credit_held_cents: 300 }))).toEqual([
      { label: 'Πληρωμές παικτών στην εφαρμογή', amount: eur('64,50') },
      { label: 'Επιστροφές σε παίκτες', amount: eur('1,00') },
      { label: 'Χρέωση υπηρεσίας Futty, μετά τη χρέωση Stripe', amount: eur('1,00') },
      { label: 'Χρέωση Stripe', amount: eur('3,50') },
      { label: 'Χρωστάς στο Futty για αυτή την κράτηση', amount: eur('0,20') },
      { label: 'Πληρώθηκαν σε εσένα στο γήπεδο (δεν στέλνονται)', amount: eur('6,00') },
      { label: 'Πίστωση που δόθηκε σε παίκτες (την κρατάς εσύ)', amount: eur('3,00') },
      { label: `Χρέωση Futty · 10 άτομα × ${eur('0,05')}`, amount: eur('-0,50') },
      { label: 'Τα χρήματά σου από την εφαρμογή', amount: eur('59,50') },
      { label: 'Σου έχουν σταλεί μέχρι τώρα', amount: eur('59,50') },
    ]);
    expect(
      purchaseMoneyLines({
        credit_purchase_id: 'cp1', name: 'Andreas', paid_at: null, amount_cents: 2000, stripe_fee_cents: 55,
        venue_cents: 1945, this_payout_cents: 1945,
      }),
    ).toEqual([
      { label: 'Πίστωση που αγοράστηκε', amount: eur('20,00') },
      { label: 'Χρέωση Stripe', amount: eur('-0,55') },
      { label: 'Τα χρήματά σου από την εφαρμογή', amount: eur('19,45') },
    ]);
  });

  it('refusals', () => {
    expect(describePayoutError('not_venue_staff')).toBe('Τις εκκαθαρίσεις τις βλέπει μόνο ο λογαριασμός ιδιοκτήτη του γηπέδου.');
    expect(describePayoutError('venue_not_found')).toBe('Δεν βρέθηκε αυτό το γήπεδο.');
    expect(describePayoutError('not_onboarded')).toBe('Ρύθμισε πρώτα τις εκκαθαρίσεις.');
    expect(describePayoutError('payout_not_found')).toBe('Δεν βρέθηκε αυτή η εκκαθάριση.');
    expect(describePayoutError('stripe_unavailable')).toBe('Το Stripe δεν απάντησε. Δοκίμασε ξανά σε ένα λεπτό.');
    expect(describePayoutError('')).toBe('Δεν ήταν δυνατή η φόρτωση των εκκαθαρίσεων. Δοκίμασε ξανά.');
  });
});

describe('lib/revenue-export in Greek', () => {
  it('says why nothing was shared', async () => {
    mockRpc.mockResolvedValue({ data: revenueExport(), error: null });
    mockSharing = false;
    expect(await exportRevenueCsv('v1', 'day', '2026-11-17', revenueScreenMatchingExport())).toEqual({
      status: 'error',
      message: 'Η κοινοποίηση δεν είναι διαθέσιμη σε αυτό το κινητό.',
    });
    mockSharing = true;
    expect(await exportRevenueCsv('v1', 'day', '2026-11-17', revenueScreenMatchingExport())).toEqual({
      status: 'error',
      message: 'Δεν ήταν δυνατή η κοινοποίηση του αρχείου. Δοκίμασε ξανά.',
    });
    // Rows that don't add up to their totals: the file is refused.
    mockRpc.mockResolvedValue({ data: { ...revenueExport(), rows: [], sources: [], totals: revenueExport().totals }, error: null });
    expect(await exportPayoutsCsv('v1', 'day', '2026-11-17')).toEqual({
      status: 'error',
      message: 'Η εξαγωγή δεν συμφωνούσε με τα σύνολά της. Δοκίμασε ξανά.',
    });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'range_too_long' } });
    expect(await exportPayoutsCsv('v1', 'day', '2026-11-17')).toEqual({
      status: 'error',
      message: 'Διάλεξε διάστημα έως 31 ημέρες.',
    });
  });
});

describe('lib/venue-insights in Greek', () => {
  it('weeks and days', () => {
    expect(weekLabel('2026-11-23', '2026-11-29')).toBe('23 έως 29 Νοεμβρίου');
    expect(weekLabel('2026-12-28', '2027-01-03')).toBe('28 Δεκεμβρίου έως 3 Ιανουαρίου');
    expect(dayName('2026-11-27')).toBe('Παρασκευή');
    expect([0, 1, 2, 3, 4, 5, 6].map(shortDay)).toEqual(['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ']);
  });

  it('short days are formatDate’s Greek, Monday first (Anghelo, review of #426)', () => {
    // 2026-11-23 is a Monday.
    const fromIntl = [23, 24, 25, 26, 27, 28, 29].map((d) =>
      formatDate(new Date(Date.UTC(2026, 10, d, 12)), { timeZone: 'UTC', weekday: 'short' }),
    );
    expect([0, 1, 2, 3, 4, 5, 6].map(shortDay)).toEqual(fromIntl);
  });
});

describe('Greek day and month names never come from the words files’ lists', () => {
  // Put junk in the Greek lists: a Greek screen that still read them would show it.
  const LISTS = [
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => `venueToday.days.${i}`),
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `venueToday.months.${i}`),
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => `venueMoney.insights.days.${i}`),
  ];
  const saved = new Map<string, string>();
  beforeAll(() => {
    for (const key of LISTS) {
      saved.set(key, i18n.getResource('el', 'translation', key) as string);
      i18n.addResource('el', 'translation', key, 'JUNK');
    }
  });
  afterAll(() => {
    for (const [key, value] of saved) i18n.addResource('el', 'translation', key, value);
  });

  it('the insights’ short and long days, the day board’s and the money screens’ dates', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(shortDay)).toEqual(['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ']);
    expect(dayName('2026-11-27')).toBe('Παρασκευή');
    expect(byDayLabel(weeklyKpis('2026-11-23').occupancy.by_day)).toMatch(/^Πληρότητα ανά ημέρα: Δευτέρα 41%/);
    expect(formatDay('2026-11-16')).toBe('Δευ 16 Νοε 2026');
    expect(dayTitle('2026-11-22', '2026-11-16')).toBe('Κυρ 22 Νοε');
    expect(dayDatePill('2026-11-17', '2026-11-16')).toBe('Τρί 17 Νοε');
  });
});

describe('lib/venue-insights in Greek: charts, changes and refusals', () => {
  it('the charts read aloud', () => {
    const week = weeklyKpis('2026-11-23');
    expect(byDayLabel(week.occupancy.by_day)).toBe(
      'Πληρότητα ανά ημέρα: Δευτέρα 41%, Τρίτη 47%, Τετάρτη κλειστό, Πέμπτη 61%, Παρασκευή 68%, Σάββατο 54%, Κυριακή 38%',
    );
    expect(byHourLabel(week.occupancy.by_hour)).toBe(
      'Ανά ώρα: Δευτέρα: 18:00 0%, 19:00 50%; Τρίτη: 19:00 100%; Κυριακή: 23:00 50%',
    );
    expect(byHourLabel([])).toBe('Ανά ώρα: χωρίς ώρες λειτουργίας');
  });

  it('change pills and how they are read', () => {
    expect(pointsChange(52, 49)).toEqual({ label: '+3 μον.', tone: 'positive' });
    expect(spokenChange(pointsChange(52, 49))).toBe('αύξηση 3 μονάδες');
    expect(spokenChange(pointsChange(48, 49))).toBe('μείωση 1 μονάδα');
    expect(spokenChange(pointsChange(49, 49))).toBe('καμία αλλαγή');
    expect(spokenChange({ label: '+4', tone: 'positive' })).toBe('αύξηση 4');
    expect(spokenChange({ label: '−7%', tone: 'danger' })).toBe('μείωση 7%');
    expect(spokenChange({ label: '0%', tone: 'neutral' })).toBe('καμία αλλαγή');
    expect(spokenChange(null)).toBe('δεν εμφανίζεται αλλαγή');
  });

  it('refusals', () => {
    expect(insightsError('not_found')).toBe('Αυτό το γήπεδο δεν είναι συνδεδεμένο με τον λογαριασμό σου.');
    expect(insightsError('boom')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
  });
});

describe('the new helpers keep English as it was', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('short and long day names', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(shortDay)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(dayName('2026-11-27')).toBe('Friday');
    expect(spokenChange(pointsChange(48, 49))).toBe('down 1 point');
  });

  it('a month and a week', () => {
    expect(periodLabel('month', '2026-09-01', '2026-09-30', '2026-11-17')).toBe('September 2026');
    expect(formatDay('2026-09-01')).toBe('Tue 1 Sep 2026');
  });
});
