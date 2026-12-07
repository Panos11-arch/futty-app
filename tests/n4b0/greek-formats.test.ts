// N4b-0: the date, time, money and decimal helpers that screens call, on a
// Greek phone (decision B: "Σάβ 5 Δεκ", "Σήμερα", "Αύριο", Cyprus time,
// 24-hour; decision A: "6,45 €"; decimals "4,8", approved by Panos). Each also
// keeps today's English, which the files' own tests already pin.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'c0ffee00-0000-4000-8000-000000000001' }));

import { calendarMonths, dayChipLabel, daysChipLabel, slotLabel } from '@/lib/booking-search';
import { dayTitle as findMatchDayTitle } from '@/lib/find-match';
import { i18n } from '@/lib/i18n';
import { datePillLabel, inboxTime } from '@/lib/messages';
import { formatMatchWhen } from '@/lib/match/format';
import { formatLevel } from '@/lib/match/levels';
import { formatChange } from '@/lib/match/power-ranking-api';
import { formatMatchRating } from '@/lib/match/rating';
import { entryFeeAmount, tournamentDates } from '@/lib/match/tournament-api';
import { dayTimeLabel } from '@/lib/next-game';
import { formatDay, periodLabel } from '@/lib/venue-money';
import { dayTitle as venueDayTitle } from '@/lib/venue-today';

const NBSP = '\u00A0';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each([
  ['en', 'Sat 5 Dec · 19:00', 'Today', 'Sun 6', 'Sat 5 Dec · 19:00–20:00', 'December 2026', 'Tomorrow', 'Sunday 6 Dec'],
  ['el', 'Σάβ 5 Δεκ · 19:00', 'Σήμερα', 'Κυρ 6', 'Σάβ 5 Δεκ · 19:00–20:00', 'Δεκέμβριος 2026', 'Αύριο', 'Κυριακή 6 Δεκ'],
])('%s: dates', (lang, matchWhen, today, chip, slot, month, tomorrow, longDay) => {
  beforeEach(() => i18n.changeLanguage(lang));

  it('a match: Cyprus day and 24-hour time', () => {
    expect(formatMatchWhen('2026-12-05T17:00:00Z')).toBe(matchWhen);
  });

  it('booking search: day chips, slots and the month calendar', () => {
    expect(dayChipLabel('2026-12-05', '2026-12-05')).toBe(today);
    expect(dayChipLabel('2026-12-06', '2026-12-05')).toBe(chip);
    expect(daysChipLabel(['2026-12-05', '2026-12-06'], '2026-12-05')).toBe(`${today} +1`);
    expect(slotLabel('2026-12-05', '19:00:00', '20:00:00')).toBe(slot);
    expect(calendarMonths('2026-12-05', 7)[0].title).toBe(month);
  });

  it('find a match: Today, Tomorrow, then the long weekday', () => {
    expect(findMatchDayTitle('2026-12-05', '2026-12-05')).toBe(today);
    expect(findMatchDayTitle('2026-12-06', '2026-12-05')).toBe(tomorrow);
    expect(findMatchDayTitle('2026-12-06', '2026-12-04')).toBe(longDay);
  });

  it('Home’s next game: Today and Tomorrow in Cyprus, then the weekday', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    expect(dayTimeLabel('2026-12-05T18:00:00Z', now)).toBe(`${today} 20:00`);
    expect(dayTimeLabel('2026-12-06T18:00:00Z', now)).toBe(`${tomorrow} 20:00`);
    // 23:30 on Saturday in Cyprus is 21:30 UTC: still today.
    expect(dayTimeLabel('2026-12-05T21:30:00Z', now)).toBe(`${today} 23:30`);
  });
});

describe('Greek only', () => {
  beforeEach(() => i18n.changeLanguage('el'));

  it('messages: Σήμερα, Χθες, a weekday this week, else the date', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    expect(datePillLabel('2026-12-07T08:00:00Z', now)).toBe('Σήμερα');
    expect(datePillLabel('2026-12-06T08:00:00Z', now)).toBe('Χθες');
    expect(datePillLabel('2026-12-03T08:00:00Z', now)).toBe('Πέμπτη');
    expect(datePillLabel('2026-11-24T08:00:00Z', now)).toBe('24 Νοε 2026');
    expect(inboxTime('2026-12-07T08:05:00Z', now)).toBe('10:05');
    expect(inboxTime('2026-12-06T08:00:00Z', now)).toBe('Χθες');
    expect(inboxTime('2026-11-24T08:00:00Z', now)).toBe('24/11/26');
  });

  it('venue Today: Σήμερα, Αύριο, Χθες, else the day', () => {
    expect(venueDayTitle('2026-12-05', '2026-12-05')).toBe('Σήμερα');
    expect(venueDayTitle('2026-12-06', '2026-12-05')).toBe('Αύριο');
    expect(venueDayTitle('2026-12-04', '2026-12-05')).toBe('Χθες');
    expect(venueDayTitle('2026-12-12', '2026-12-05')).toBe('Σάβ 12 Δεκ');
  });

  it('venue money: day, period and month titles', () => {
    expect(formatDay('2027-01-01')).toBe('Παρ 1 Ιαν 2027');
    expect(periodLabel('day', '2026-12-05', '2026-12-05', '2026-12-05')).toBe('Σήμερα');
    expect(periodLabel('day', '2026-12-04', '2026-12-04', '2026-12-05')).toBe('Χθες');
    expect(periodLabel('month', '2026-12-01', '2026-12-31', '2026-12-05')).toBe('Δεκέμβριος 2026');
  });

  it('tournaments: dates and the entry fee', () => {
    expect(tournamentDates({ startDate: '2026-12-06', endDate: '2026-12-06' })).toContain('6 Δεκ');
    expect(entryFeeAmount(1200)).toBe(`12${NBSP}€ per player`);
    expect(entryFeeAmount(1250)).toBe(`12,50${NBSP}€ per player`);
  });

  it('decimals: a comma; scores and times are not decimals', () => {
    expect(formatLevel(4.8)).toBe('4,8');
    expect(formatLevel('6.5')).toBe('6,5');
    expect(formatMatchRating(8.44)).toBe('8,4');
    expect(formatChange(1.5)).toBe('+1,5');
    expect(formatChange(-2)).toBe('−2');
    expect(formatMatchWhen('2026-12-05T16:30:00Z')).toBe('Σάβ 5 Δεκ · 18:30');
  });
});

describe('English is unchanged', () => {
  it('money, decimals and tournaments', () => {
    expect(entryFeeAmount(1200)).toBe('€12 per player');
    expect(entryFeeAmount(1250)).toBe('€12.50 per player');
    expect(formatLevel(4.8)).toBe('4.8');
    expect(formatChange(1.5)).toBe('+1.5');
    expect(formatChange(-2)).toBe('−2');
    expect(formatDay('2027-01-01')).toBe('Fri 1 Jan 2027');
    expect(venueDayTitle('2026-12-04', '2026-12-05')).toBe('Yesterday');
  });
});
