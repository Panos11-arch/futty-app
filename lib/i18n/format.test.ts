// N4b-0: dates, times, decimals and plurals in the app's language. English
// output stays exactly as today (decision 1); a Greek phone gets Greek short
// forms in Cyprus time (decision B, Panos, 7 December) and a decimal comma
// (approved by Panos, 7 December).
import { i18n } from '@/lib/i18n';
import { allCaps, appLocale, dateFormat, formatDate, formatDecimal, relativeDayLabel, tCount, weekdayCaps } from '@/lib/i18n/format';

const CYPRUS = 'Asia/Nicosia';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

const greek = () => i18n.changeLanguage('el');

describe('appLocale', () => {
  it('is en-GB in English and el-GR in Greek', async () => {
    expect(appLocale()).toBe('en-GB');
    await greek();
    expect(appLocale()).toBe('el-GR');
  });
});

describe('dateFormat', () => {
  const opts = { weekday: 'short', day: 'numeric', month: 'short', timeZone: CYPRUS } as const;
  const sat = new Date('2026-12-05T10:00:00Z');

  it('matches en-GB exactly in English', () => {
    expect(dateFormat(opts).format(sat)).toBe(new Intl.DateTimeFormat('en-GB', opts).format(sat));
    expect(dateFormat(opts).format(sat)).toBe('Sat 5 Dec');
  });

  it('gives the Greek short form on a Greek phone', async () => {
    await greek();
    expect(dateFormat(opts).format(sat)).toBe('Σάβ 5 Δεκ');
  });

  it('follows a language change instead of keeping the first one', async () => {
    const first = dateFormat(opts);
    await greek();
    expect(dateFormat(opts)).not.toBe(first);
    await i18n.changeLanguage('en');
    expect(dateFormat(opts)).toBe(first);
  });

  it('is cached per language and options', () => {
    expect(dateFormat({ ...opts })).toBe(dateFormat({ ...opts }));
  });
});

// Decision B: 24-hour in both languages. el-GR's own default is 12-hour
// ("12:00 μ.μ."), so a Greek phone gets h23 when the caller doesn't choose;
// English keeps en-GB's exact output.
describe('times are 24-hour', () => {
  const noon = new Date('2026-12-07T10:00:00Z'); // 12:00 in Cyprus
  const late = new Date('2026-12-07T22:05:00Z'); // 00:05 the next day in Cyprus
  const clock = { hour: '2-digit', minute: '2-digit', timeZone: CYPRUS } as const;
  const numeric = { hour: 'numeric', minute: '2-digit', timeZone: CYPRUS } as const;

  it('English is exactly en-GB', () => {
    for (const options of [clock, numeric]) {
      for (const date of [noon, late]) {
        expect(formatDate(date, options)).toBe(new Intl.DateTimeFormat('en-GB', options).format(date));
      }
    }
    expect(formatDate(noon, clock)).toBe('12:00');
  });

  it('Greek: no μ.μ. or π.μ.', async () => {
    await greek();
    expect(formatDate(noon, clock)).toBe('12:00');
    expect(formatDate(late, clock)).toBe('00:05');
    expect(formatDate(late, numeric)).toBe('00:05');
    expect(formatDate(noon, { weekday: 'short', day: 'numeric', month: 'short', ...clock })).toBe('Δευ 7 Δεκ, 12:00');
  });

  // Panos, 12 December (replacing bug hunt 1a, bug 32): short Greek weekdays
  // keep their accents («Σάβ», «Πέμ»); only capitals drop them (weekdayCaps).
  it('Greek: short weekdays keep their accents', async () => {
    await greek();
    const sat = new Date('2026-12-12T10:00:00Z');
    const thu = new Date('2026-12-10T10:00:00Z');
    const tue = new Date('2026-12-08T10:00:00Z');
    const day = { weekday: 'short', timeZone: CYPRUS } as const;
    expect([sat, thu, tue].map((d) => formatDate(d, day))).toEqual(['Σάβ', 'Πέμ', 'Τρί']);
    expect(formatDate(sat, { weekday: 'short', day: 'numeric', month: 'short', timeZone: CYPRUS })).toMatch(/^Σάβ\.? 12 Δεκ/);
    expect(formatDate(new Date('2026-05-05T10:00:00Z'), { month: 'long', timeZone: CYPRUS })).toBe('Μαΐου');
  });

  it('English weekdays are untouched', () => {
    const sat = new Date('2026-12-12T10:00:00Z');
    expect(formatDate(sat, { weekday: 'short', timeZone: CYPRUS })).toBe('Sat');
  });

  it("Greek: a caller's own choice stays", async () => {
    await greek();
    expect(formatDate(late, { ...clock, hourCycle: 'h23' })).toBe('00:05');
    expect(formatDate(noon, { ...clock, hour12: true })).toMatch(/μ\.μ\./);
  });
});

describe('every weekday and month', () => {
  // 1-7 June 2026 is Monday to Sunday.
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 5, 1 + i, 12)));
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 15, 12)));

  it('English is unchanged', () => {
    for (const d of days) {
      for (const weekday of ['short', 'long'] as const) {
        expect(formatDate(d, { weekday, timeZone: CYPRUS })).toBe(d.toLocaleDateString('en-GB', { weekday, timeZone: CYPRUS }));
      }
    }
    for (const d of months) {
      for (const month of ['short', 'long'] as const) {
        expect(formatDate(d, { month, timeZone: CYPRUS })).toBe(d.toLocaleDateString('en-GB', { month, timeZone: CYPRUS }));
      }
    }
  });

  it('Greek weekdays, short and long', async () => {
    await greek();
    expect(days.map((d) => formatDate(d, { weekday: 'short', timeZone: CYPRUS }))).toEqual([
      'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ',
    ]);
    expect(days.map((d) => formatDate(d, { weekday: 'long', timeZone: CYPRUS }))).toEqual([
      'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή',
    ]);
  });

  // Panos, 12 December: weekdays in capitals have no accents, and never come
  // from textTransform uppercase (which would keep «ΣΆΒ»).
  it('weekdays in capitals: no accents in Greek', async () => {
    expect(days.map((d) => weekdayCaps(d, CYPRUS))).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
    await greek();
    expect(days.map((d) => weekdayCaps(d, CYPRUS))).toEqual(['ΔΕΥ', 'ΤΡΙ', 'ΤΕΤ', 'ΠΕΜ', 'ΠΑΡ', 'ΣΑΒ', 'ΚΥΡ']);
    // A Cyprus day: 22:30 UTC on Saturday is already Sunday in Cyprus.
    expect(weekdayCaps(new Date('2026-12-05T22:30:00Z'), CYPRUS)).toBe('ΚΥΡ');
    expect(allCaps('Ρολόι')).toBe('ΡΟΛΟΪ');
  });

  it('Greek months next to a day, short and long', async () => {
    await greek();
    expect(months.map((d) => formatDate(d, { day: 'numeric', month: 'short', timeZone: CYPRUS }))).toEqual([
      '15 Ιαν', '15 Φεβ', '15 Μαρ', '15 Απρ', '15 Μαΐ', '15 Ιουν', '15 Ιουλ', '15 Αυγ', '15 Σεπ', '15 Οκτ', '15 Νοε', '15 Δεκ',
    ]);
    expect(formatDate(months[11], { day: 'numeric', month: 'long', timeZone: CYPRUS })).toBe('15 Δεκεμβρίου');
    expect(formatDate(months[11], { month: 'long', year: 'numeric', timeZone: CYPRUS })).toBe('Δεκέμβριος 2026');
  });
});

describe('around midnight in Cyprus', () => {
  const opts = { weekday: 'short', day: 'numeric', month: 'short', timeZone: CYPRUS } as const;
  const time = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: CYPRUS } as const;

  it.each([
    // Winter, UTC+2: 21:59 UTC is still Saturday; 22:00 UTC is Sunday in Cyprus.
    ['2026-12-05T21:59:00Z', 'Sat 5 Dec', 'Σάβ 5 Δεκ', '23:59'],
    ['2026-12-05T22:00:00Z', 'Sun 6 Dec', 'Κυρ 6 Δεκ', '00:00'],
    // Summer, UTC+3.
    ['2026-07-04T20:59:00Z', 'Sat 4 Jul', 'Σάβ 4 Ιουλ', '23:59'],
    ['2026-07-04T21:00:00Z', 'Sun 5 Jul', 'Κυρ 5 Ιουλ', '00:00'],
  ])('%s', async (iso, en, el, clock) => {
    const d = new Date(iso);
    expect(formatDate(d, opts)).toBe(en);
    expect(formatDate(d, time)).toBe(clock);
    await greek();
    expect(formatDate(d, opts)).toBe(el);
    // 24-hour times, the same digits in both languages.
    expect(formatDate(d, time)).toBe(clock);
  });
});

describe('relativeDayLabel', () => {
  it.each([
    ['2026-12-07', 'Today', 'Σήμερα'],
    ['2026-12-08', 'Tomorrow', 'Αύριο'],
    ['2026-12-06', 'Yesterday', 'Χθες'],
  ])('%s', async (day, en, el) => {
    expect(relativeDayLabel(day, '2026-12-07')).toBe(en);
    await greek();
    expect(relativeDayLabel(day, '2026-12-07')).toBe(el);
  });

  it('is null on any other day, across months and years', () => {
    expect(relativeDayLabel('2026-12-09', '2026-12-07')).toBeNull();
    expect(relativeDayLabel('2026-12-05', '2026-12-07')).toBeNull();
    expect(relativeDayLabel('2027-01-01', '2026-12-31')).toBe('Tomorrow');
    expect(relativeDayLabel('2026-02-28', '2026-03-01')).toBe('Yesterday');
  });
});

describe('formatDecimal', () => {
  it.each([
    [4.8, 1, '4.8', '4,8'],
    [6.5, 1, '6.5', '6,5'],
    [1.25, 2, '1.25', '1,25'],
    [7, 1, '7.0', '7,0'],
    [-0.4, 1, '-0.4', '-0,4'],
  ])('%d with %d digits', async (value, digits, en, el) => {
    expect(formatDecimal(value, digits)).toBe(en);
    expect(formatDecimal(value, digits)).toBe(value.toFixed(digits));
    await greek();
    expect(formatDecimal(value, digits)).toBe(el);
  });
});

describe('tCount', () => {
  beforeAll(() => {
    i18n.addResource('en', 'translation', 'test.games_one', '{count} game');
    i18n.addResource('en', 'translation', 'test.games_other', '{count} games');
    i18n.addResource('el', 'translation', 'test.games_one', '{count} αγώνας');
    i18n.addResource('el', 'translation', 'test.games_other', '{count} αγώνες');
    i18n.addResource('en', 'translation', 'test.goals_one', '{name}: {count} goal');
    i18n.addResource('en', 'translation', 'test.goals_other', '{name}: {count} goals');
  });

  it.each([
    [0, '0 games', '0 αγώνες'],
    [1, '1 game', '1 αγώνας'],
    [2, '2 games', '2 αγώνες'],
    [5, '5 games', '5 αγώνες'],
  ])('%d', async (count, en, el) => {
    expect(tCount('test.games', count)).toBe(en);
    await greek();
    expect(tCount('test.games', count)).toBe(el);
  });

  it('passes other values through', () => {
    expect(tCount('test.goals', 1, { name: 'Ana' })).toBe('Ana: 1 goal');
    expect(tCount('test.goals', 3, { name: 'Ana' })).toBe('Ana: 3 goals');
  });
});
