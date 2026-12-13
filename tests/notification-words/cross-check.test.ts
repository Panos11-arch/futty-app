// N4c-1a: the inbox (lib/notification-words.ts) and the pushes
// (supabase/functions/_shared/notification-text.ts) build the same words from
// the same notification, in both languages, and old-style notifications show
// their stored text. The fixtures are the server's: each is a writer's stored
// English plus its values (supabase/functions/_shared/notification-text.fixtures.ts).
import path from 'node:path';

import { i18n } from '@/lib/i18n';
import { hasValueWords, notificationText } from '@/lib/notification-words';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// Loaded by path: the Edge Functions are Deno files outside the app's tsconfig.
const SHARED = path.resolve(__dirname, '..', '..', 'supabase', 'functions', '_shared');
type Fixture = {
  name: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  en: { title: string; body: string };
  el: { title: string; body: string };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { FIXTURES } = require(path.join(SHARED, 'notification-text.fixtures.ts')) as { FIXTURES: Fixture[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const server = require(path.join(SHARED, 'notification-text.ts')) as {
  notificationText: (n: Omit<Fixture, 'name' | 'en' | 'el'>, language: unknown) => { title: string; body: string };
};

const stored = (f: Fixture) => ({ type: f.type, title: f.title, body: f.body, data: f.data });

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each(FIXTURES.map((f) => [f.name, f] as const))('%s', (_name, f) => {
  it('English: word for word as today, the same as the push', async () => {
    await i18n.changeLanguage('en');
    expect(notificationText(stored(f))).toEqual(f.en);
    expect(server.notificationText(stored(f), 'en')).toEqual(f.en);
  });

  it('Greek: the same words as the push', async () => {
    await i18n.changeLanguage('el');
    expect(notificationText(stored(f))).toEqual(f.el);
    expect(server.notificationText(stored(f), 'el')).toEqual(f.el);
  });
});

describe('the inbox words', () => {
  const credit = FIXTURES.find((f) => f.name === 'credit_released')!;

  it('follow a live language switch (built when shown, never kept)', async () => {
    expect(notificationText(stored(credit))).toEqual(credit.en);
    await i18n.changeLanguage('el');
    expect(notificationText(stored(credit))).toEqual(credit.el);
    await i18n.changeLanguage('en');
    expect(notificationText(stored(credit))).toEqual(credit.en);
  });

  it('an old-style notification (no marker) shows its stored text, in either language', async () => {
    const old = { type: 'match_score_rejected', title: 'Stored title', body: 'Stored body.', data: { matchId: 'm1' } };
    await i18n.changeLanguage('el');
    expect(notificationText(old)).toEqual({ title: 'Stored title', body: 'Stored body.' });
    expect(notificationText({ ...old, data: null })).toEqual({ title: 'Stored title', body: 'Stored body.' });
  });

  it('a marker row with no words for its type or variant shows its stored English (decision 12)', async () => {
    await i18n.changeLanguage('el');
    const unknownType = { type: 'not_a_type_yet', title: 'Stored', body: 'English.', data: { words: 'values' } };
    expect(notificationText(unknownType)).toEqual({ title: 'Stored', body: 'English.' });
    const unknownVariant = { ...unknownType, type: 'competition_not_premium', data: { words: 'values', variant: 'double_loss' } };
    expect(notificationText(unknownVariant)).toEqual({ title: 'Stored', body: 'English.' });
  });

  it('a value that is not cents or a date is shown as it is', () => {
    const n = { type: 'credit_released', title: 'x', body: 'y', data: { words: 'values', amount_cents: 'lots', venue: null } };
    expect(notificationText(n).body).toBe('Your lots credit at  can be used again.');
    const day = { type: 'booking_invite_declined', title: 'x', body: 'y', data: { words: 'values', name: 'Maria', day: 'soon', time: '20:00' } };
    expect(notificationText(day).body).toBe('Maria declined your game invite for soon at 20:00.');
  });

  it('knows the marker', () => {
    expect(hasValueWords({ words: 'values' })).toBe(true);
    expect(hasValueWords({ words: 'other' })).toBe(false);
    expect(hasValueWords(null)).toBe(false);
  });

  // N4c-1b: codes, weekdays, an empty body and text as typed.
  it("a code is its word in the app's language, or as stored when it has no word", async () => {
    const n = (game_code: unknown) => ({
      type: 'futty_games',
      title: 'x',
      body: '',
      data: { words: 'values', variant: 'friend_beat', name: 'Maria', game_code },
    });
    expect(notificationText(n('quiz')).title).toBe('Maria beat your score in Quiz');
    expect(notificationText(n('duo')).title).toBe('Maria beat your score in duo');
    expect(notificationText(n(null)).title).toBe('Maria beat your score in ');
    await i18n.changeLanguage('el');
    expect(notificationText(n('quiz')).title).toBe('Maria ξεπέρασε το σκορ σου στο «Κουίζ»');
    expect(notificationText(n('duo')).title).toBe('Maria ξεπέρασε το σκορ σου στο «duo»');
    expect(server.notificationText(n('duo'), 'el')).toEqual(notificationText(n('duo')));
  });

  it("a weekday is the Cyprus date's short weekday in both languages, the same as the push", async () => {
    const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', 'soon'];
    const n = (day: string) => ({
      type: 'squad_post',
      title: 'x',
      body: 'y',
      data: { words: 'values', variant: 'players', name: 'M', format_code: 'f', venue: 'V', kickoff_weekday: day, time: '20:00' },
    });
    expect(days.map((d) => notificationText(n(d)).body.slice(-9))).toEqual([
      'Sun 20:00', 'Mon 20:00', 'Tue 20:00', 'Wed 20:00', 'Thu 20:00', 'Fri 20:00', 'Sat 20:00', 'oon 20:00',
    ]);
    await i18n.changeLanguage('el');
    for (const d of days) expect(notificationText(n(d))).toEqual(server.notificationText(n(d), 'el'));
    expect(notificationText(n(days[6])).body).toBe('M ψάχνει παίκτες — f στο V, Σάβ 20:00');
  });

  it('words with a title and no body give an empty body, in Greek too', async () => {
    await i18n.changeLanguage('el');
    const n = { type: 'futty_games', title: 'x', body: '', data: { words: 'values', variant: 'streak', kind: 'streak' } };
    expect(notificationText(n)).toEqual({ title: 'Μη χάσεις το σερί σου', body: '' });
  });

  it("a message and a moderator's reason are shown as typed, braces and all", async () => {
    await i18n.changeLanguage('el');
    const n = { type: 'message_new', title: 'x', body: 'y', data: { words: 'values', sender: 'Maria', message: 'Meet at {time}, $t(push.dates.day)' } };
    expect(notificationText(n)).toEqual({ title: 'Maria', body: 'Meet at {time}, $t(push.dates.day)' });
  });

  // N4c-1c: clauses, tenths and day-word variants, the same as the push.
  type Stored = { type: string; title: string; body: string; data: Record<string, unknown> };
  const both = async (n: Stored) => {
    await i18n.changeLanguage('en');
    const en = notificationText(n);
    expect(en).toEqual(server.notificationText(n, 'en'));
    await i18n.changeLanguage('el');
    const el = notificationText(n);
    expect(el).toEqual(server.notificationText(n, 'el'));
    return { en: en.body, el: el.body };
  };
  const reminder = (data: Record<string, unknown>): Stored => ({
    type: 'match_reminder_2h',
    title: 'x',
    body: 'y',
    data: { words: 'values', venue: 'Kato', time: '20:00', ...data },
  });

  it('a clause takes its plural from its own count', async () => {
    expect(await both(reminder({ players_clause: 'in', players_count: 1, paid_clause: 'unpaid', paid_count: 1 }))).toEqual({
      en: "Kato at 20:00. 1 in, 1 hasn't paid.",
      el: 'Kato στις 20:00. Συμμετέχει 1, 1 δεν έχει πληρώσει.',
    });
    expect(await both(reminder({ players_clause: 'in', players_count: 0, paid_clause: 'unpaid', paid_count: 2 }))).toEqual({
      en: "Kato at 20:00. 0 in, 2 haven't paid.",
      el: 'Kato στις 20:00. Συμμετέχουν 0, 2 δεν έχουν πληρώσει.',
    });
  });

  it('a null clause is nothing; a clause with no word is its code', async () => {
    expect(await both(reminder({ players_clause: 'in', players_count: 6, paid_clause: null }))).toEqual({
      en: 'Kato at 20:00. 6 in.',
      el: 'Kato στις 20:00. Συμμετέχουν 6.',
    });
    expect((await both(reminder({ players_clause: 'in', players_count: 6, paid_clause: 'half' }))).en).toBe('Kato at 20:00. 6 inhalf.');
  });

  it("tenths have one decimal and the language's separator", async () => {
    const n = (rating_tenths: unknown): Stored => ({
      type: 'premium_offers',
      title: 'x',
      body: 'y',
      data: { words: 'values', area: 'Kato', format_code: '5-a-side', rating_tenths },
    });
    const rating = (text: string) => text.slice(text.indexOf('(') + 1, text.indexOf(')'));
    const cases: [unknown, string, string][] = [
      [70, '7.0', '7,0'],
      [75, '7.5', '7,5'],
      [100, '10.0', '10,0'],
      [5, '0.5', '0,5'],
      [7.5, '7.5', '7.5'],
      [null, '', ''],
    ];
    for (const [tenths, en, el] of cases) {
      const out = await both(n(tenths));
      expect([rating(out.en), rating(out.el)]).toEqual([en, el]);
    }
  });

  it('a day word with no words (not today or tomorrow) shows the stored English', async () => {
    await i18n.changeLanguage('el');
    const n = { type: 'motm_vote_open', title: 'Man of the match', body: 'Stored English.', data: { words: 'values', variant: 'Saturday' } };
    expect(notificationText(n)).toEqual({ title: 'Man of the match', body: 'Stored English.' });
  });
  // N4c-1d: three more date styles and durations, the same as the push.
  it('each date style is as to_char writes it in English, never padded in Greek', async () => {
    const moved: Stored = {
      type: 'booking_pitch_moved', title: 'x', body: 'y',
      data: { words: 'values', pitches: 'P1', venue: 'Kato', game_fullday: '2026-12-05', time: '20:00' },
    };
    expect(await both(moved)).toEqual({
      en: 'Your game at Kato on Saturday 05 Dec at 20:00 is now on P1. Everything else stays the same.',
      el: 'Ο αγώνας σου στο Kato, Σάββατο 5 Δεκ στις 20:00 άλλαξε γήπεδο: P1. Όλα τα άλλα μένουν ίδια.',
    });
    const invite: Stored = {
      type: 'booking_invite', title: 'x', body: 'y',
      data: { words: 'values', inviter: 'M', venue: 'Kato', game_padday: '2026-05-08', time: '09:00' },
    };
    expect(await both(invite)).toEqual({
      en: 'M invited you to play at Kato on Fri 08 May at 09:00.',
      el: 'M σε κάλεσε να παίξεις στο Kato, Παρ 8 Μαΐ στις 09:00.',
    });
    const closed: Stored = {
      type: 'venue_closed_new_bookings', title: 'x', body: 'y',
      data: { words: 'values', venue: 'Kato', game_longdate: '2026-05-09', time: '20:00' },
    };
    expect(await both(closed)).toEqual({
      en: 'Your game on Saturday 9 May at 20:00 is still on.',
      el: 'Ο αγώνας σου, Σάββατο 9 Μαΐου στις 20:00, γίνεται κανονικά.',
    });
  });

  it('a duration is as rule_duration_words: whole hours as hours, anything else in minutes', async () => {
    const lapsed = (window_minutes: unknown): Stored => ({
      type: 'booking_spot_lapsed', title: 'x', body: 'y',
      data: { words: 'values', window_minutes, venue: 'K', game_fullday: '2026-12-05', time: '20:00' },
    });
    const cases: [unknown, string, string][] = [
      [0, '0 minutes', '0 λεπτά'],
      [1, '1 minute', '1 λεπτό'],
      [30, '30 minutes', '30 λεπτά'],
      [60, '1 hour', '1 ώρα'],
      [90, '90 minutes', '90 λεπτά'],
      [120, '2 hours', '2 ώρες'],
    ];
    for (const [minutes, en, el] of cases) {
      const out = await both(lapsed(minutes));
      expect(out.en).toContain(`within ${en} for`);
      expect(out.el).toContain(`μέσα σε ${el} για`);
    }
  });

  it('a saved search slot takes its plural from its minutes; a squad post has none', async () => {
    const search = (data: Record<string, unknown>): Stored => ({
      type: 'saved_search_match', title: 'x', body: 'y',
      data: { words: 'values', venue: 'K', notice_longdate: '2026-12-05', time: '20:00', format: '5-a-side', ...data },
    });
    expect((await both(search({ variant: 'slot', minutes: 1 }))).el).toBe('K, Σάββατο 5 Δεκεμβρίου στις 20:00: 5x5 για 1 λεπτό.');
    expect((await both(search({ variant: 'slot', minutes: 90 }))).en).toBe('K, Saturday 5 December at 20:00: 5-a-side for 90 minutes.');
    expect((await both(search({ variant: 'squad_post' }))).el).toBe('K, Σάββατο 5 Δεκεμβρίου στις 20:00: 5x5.');
  });
});

// Spec 13 "Moving bookings" (13 December): the inbox and the push agree, and a
// row missing a value it needs shows its stored English, in either language.
describe('the move notifications', () => {
  const storedText = { title: 'Stored title', body: 'Stored body' };
  const moved = { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-06', time: '09:00', pitches: 'Pitch 1 + 2' };
  const pay = { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-13', time: '19:00', amount_cents: 4180, pay_by_time: '16:05' };

  it.each([
    ['en', 'Your booking was moved: Sun 06 Dec, 09:00, Pitch 1 + 2'],
    ['el', 'Η κράτησή σου μετακινήθηκε: Κυρ 6 Δεκ, 09:00, Pitch 1 + 2'],
  ])('a single-digit day in %s is as the push writes it', async (language, body) => {
    await i18n.changeLanguage(language);
    const n = { type: 'booking_moved', ...storedText, data: moved };
    expect(notificationText(n).body).toBe(body);
    expect(server.notificationText(n, language).body).toBe(body);
  });

  const { game_padday: _day, ...withoutDay } = moved;
  const { pay_by_time: _time, ...withoutTime } = pay;
  it.each([
    ['booking_moved', 'with game_fullday only (PR 521 as first written)', { ...withoutDay, game_fullday: '2026-12-13' }],
    ['booking_moved', 'with no time', { ...moved, time: null }],
    ['booking_moved', 'with no pitches', { ...moved, pitches: undefined }],
    ['booking_move_pay_difference', 'with no deadline', withoutTime],
    ['booking_move_pay_difference', 'with an amount that is not cents', { ...pay, amount_cents: '41.80' }],
    ['booking_move_pay_difference', 'with no amount', { ...pay, amount_cents: null }],
  ])('%s %s shows the stored English', async (type, _case, data) => {
    for (const language of ['en', 'el']) {
      await i18n.changeLanguage(language);
      const n = { type, ...storedText, data };
      expect(notificationText(n)).toEqual(storedText);
      expect(server.notificationText(n, language)).toEqual(storedText);
    }
  });
});
