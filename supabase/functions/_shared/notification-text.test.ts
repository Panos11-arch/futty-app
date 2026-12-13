// N4c-1a: a push's words, built from a notification's type and values in
// the receiver's language (profiles.language; none = English).
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { FORMAT_CASES, FORMAT_WORDS, NOT_FORMATS } from './notification-formats.fixtures.ts';
import { FIXTURES } from './notification-text.fixtures.ts';
import { hasValueWords, notificationText, pushWords, wordsLanguage } from './notification-text.ts';
import { NOTIFICATION_WORDS } from './notification-words.ts';

for (const f of FIXTURES) {
  Deno.test(`${f.name}: English word for word as today, for an English or no-language player`, () => {
    const n = { type: f.type, title: f.title, body: f.body, data: f.data };
    deepStrictEqual(notificationText(n, 'en'), f.en);
    deepStrictEqual(notificationText(n, null), f.en);
    deepStrictEqual(notificationText(n, undefined), f.en);
  });

  Deno.test(`${f.name}: Greek for a Greek player`, () => {
    deepStrictEqual(notificationText({ type: f.type, title: f.title, body: f.body, data: f.data }, 'el'), f.el);
  });
}

Deno.test('drift guard: with the marker and words, the English built from the values is the stored English', () => {
  for (const f of FIXTURES.filter((x) => hasValueWords(x.data))) {
    deepStrictEqual(f.en, { title: f.title, body: f.body }, f.name);
  }
});

Deno.test('the marker is "words": "values" and nothing else', () => {
  strictEqual(hasValueWords({ words: 'values' }), true);
  strictEqual(hasValueWords({ words: 'other' }), false);
  strictEqual(hasValueWords({}), false);
  strictEqual(hasValueWords(null), false);
  strictEqual(hasValueWords(undefined), false);
});

Deno.test('a language the app does not have, or none, is English', () => {
  strictEqual(wordsLanguage('el'), 'el');
  strictEqual(wordsLanguage('en'), 'en');
  strictEqual(wordsLanguage('fr'), 'en');
  strictEqual(wordsLanguage(null), 'en');
});

// Android bug hunt 12 Dec (bug 11): the _clock value kind, across both 2026
// clock changes (the UK and Cyprus both move at 01:00 UTC).
Deno.test('a _clock value: HH:MM in UK time with "UK time" for EFEK, Cyprus time otherwise', () => {
  const n = (clock: string, efek: boolean) => ({
    type: 'match_reminder_2h',
    title: 'Kick-off in 2 hours',
    body: '',
    data: { words: 'values', venue: 'X', time: 'old', time_clock: clock, efek, players_clause: 'in', players_count: 6, paid_clause: 'all_paid' },
  });
  const cases: [string, string, string][] = [
    ['2026-03-29T00:30:00+00:00', '00:30 UK time', '02:30'],
    ['2026-03-29T01:30:00+00:00', '02:30 UK time', '04:30'],
    ['2026-10-25T00:30:00+00:00', '01:30 UK time', '03:30'],
    ['2026-10-25T01:30:00+00:00', '01:30 UK time', '03:30'],
    ['2026-12-12T23:30:00+00:00', '23:30 UK time', '01:30'],
  ];
  for (const [clock, uk, cyprus] of cases) {
    strictEqual(notificationText(n(clock, true), 'en').body, `X at ${uk}. 6 in, all paid.`, clock);
    strictEqual(notificationText(n(clock, false), 'en').body, `X at ${cyprus}. 6 in, all paid.`, clock);
  }
  strictEqual(notificationText(n('2026-12-12T23:30:00+00:00', true), 'el').body, 'X στις 23:30 ώρα Αγγλίας. Συμμετέχουν 6, όλοι έχουν πληρώσει.');
});

Deno.test('a _clock value that is not an instant is shown as it is', () => {
  const data = { words: 'values', venue: 'X', time_clock: 'soon', players_clause: 'in', players_count: 6, paid_clause: 'all_paid' };
  strictEqual(notificationText({ type: 'match_reminder_2h', title: 't', body: 'b', data }, 'en').body, 'X at soon. 6 in, all paid.');
});

Deno.test('a missing value is empty, as SQL format() writes a null', () => {
  const n = { type: 'booking_invite_declined', title: 'Game invite', body: 'x', data: { words: 'values', day: '2026-09-05', time: '20:00' } };
  strictEqual(notificationText(n, 'en').body, ' declined your game invite for Sat 5 Sep at 20:00.');
});

Deno.test('a value that is not a date or cents is shown as it is', () => {
  const n = {
    type: 'booking_invite_declined',
    title: 'Game invite',
    body: 'x',
    data: { words: 'values', name: 'Maria', day: 'soon', time: '20:00' },
  };
  strictEqual(notificationText(n, 'en').body, 'Maria declined your game invite for soon at 20:00.');
  const money = { type: 'credit_released', title: 'x', body: 'y', data: { words: 'values', amount_cents: 'lots', venue: 'Kato' } };
  strictEqual(notificationText(money, 'en').body, 'Your lots credit at Kato can be used again.');
});

Deno.test('the Live Activity words, in both languages', () => {
  strictEqual(pushWords('en', 'next_game_lock_screen.title'), 'Next game');
  strictEqual(pushWords('el', 'next_game_lock_screen.title'), 'Επόμενος αγώνας');
  strictEqual(pushWords('el', 'next_game_lock_screen.body', { venue: 'Kato Park', time: '20:00' }), 'Kato Park, 20:00');
  strictEqual(pushWords(null, 'next_game_lock_screen.body_no_venue', { time: '20:00' }), '20:00');
});

// ---- N4c-1b: codes and weekdays ----

Deno.test('a code is shown as its word in each language, or as it is when it has no word', () => {
  const n = (game_code: unknown) => ({
    type: 'futty_games',
    title: 'x',
    body: '',
    data: { words: 'values', variant: 'friend_beat', name: 'Maria', game_code },
  });
  strictEqual(notificationText(n('quiz'), 'en').title, 'Maria beat your score in Quiz');
  strictEqual(notificationText(n('quiz'), 'el').title, 'Maria ξεπέρασε το σκορ σου στο «Κουίζ»');
  strictEqual(notificationText(n('duo'), 'en').title, 'Maria beat your score in duo');
  strictEqual(notificationText(n('duo'), 'el').title, 'Maria ξεπέρασε το σκορ σου στο «duo»');
  strictEqual(notificationText(n(null), 'en').title, 'Maria beat your score in ');
});

Deno.test('a level code has no words yet, so it shows as stored; the format has its words (N4c-FMT)', () => {
  const n = {
    type: 'squad_post',
    title: 'x',
    body: 'y',
    data: { words: 'values', variant: 'opposition_level', team: 'Bibs', level_code: 'Platinum', format_code: '6-a-side', venue: 'Kato', kickoff_weekday: '2026-12-16', time: '20:00' },
  };
  deepStrictEqual(notificationText(n, 'el'), {
    title: 'Ζητείται αντίπαλη ομάδα επιπέδου Platinum',
    body: 'Η ομάδα Bibs ψάχνει αντίπαλη ομάδα επιπέδου Platinum — 6x6 στο Kato, Τετ 20:00',
  });
});

Deno.test('a weekday is the Cyprus date\'s short weekday, every day of the week', () => {
  const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const el = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
  days.forEach((day, i) => {
    const n = { type: 'squad_post', title: 'x', body: 'y', data: { words: 'values', variant: 'players', name: 'M', format_code: 'f', venue: 'V', kickoff_weekday: day, time: '20:00' } };
    strictEqual(notificationText(n, 'en').body, `M needs players — f at V, ${en[i]} 20:00`);
    strictEqual(notificationText(n, 'el').body, `M ψάχνει παίκτες — f στο V, ${el[i]} 20:00`);
  });
  const odd = { type: 'squad_post', title: 'x', body: 'y', data: { words: 'values', variant: 'players', name: 'M', format_code: 'f', venue: 'V', kickoff_weekday: 'soon', time: '20:00' } };
  strictEqual(notificationText(odd, 'en').body, 'M needs players — f at V, soon 20:00');
});

Deno.test('words with a title and no body give an empty body, in both languages', () => {
  const n = { type: 'futty_games', title: 'x', body: '', data: { words: 'values', variant: 'ready', kind: 'ready' } };
  deepStrictEqual(notificationText(n, 'en'), { title: "Today's games are ready", body: '' });
  deepStrictEqual(notificationText(n, 'el'), { title: 'Τα σημερινά παιχνίδια είναι έτοιμα', body: '' });
});

Deno.test('the moderator\'s reason and a message are shown as typed, braces and all', () => {
  const n = { type: 'message_new', title: 'x', body: 'y', data: { words: 'values', sender: 'Maria', message: 'Meet at {time}, {name}' } };
  deepStrictEqual(notificationText(n, 'el'), { title: 'Maria', body: 'Meet at {time}, {name}' });
});

// ---- N4c-1c: clauses, tenths and the day-word variants ----

const reminder = (data: Record<string, unknown>) => ({
  type: 'match_reminder_2h',
  title: 'x',
  body: 'y',
  data: { words: 'values', venue: 'Kato', time: '20:00', ...data },
});

Deno.test('a clause takes its plural from its own count, in each language', () => {
  const cases: [number, number, string, string][] = [
    [0, 2, "Kato at 20:00. 0 in, 2 haven't paid.", 'Kato στις 20:00. Συμμετέχουν 0, 2 δεν έχουν πληρώσει.'],
    [1, 1, "Kato at 20:00. 1 in, 1 hasn't paid.", 'Kato στις 20:00. Συμμετέχει 1, 1 δεν έχει πληρώσει.'],
    [2, 2, "Kato at 20:00. 2 in, 2 haven't paid.", 'Kato στις 20:00. Συμμετέχουν 2, 2 δεν έχουν πληρώσει.'],
  ];
  for (const [players, unpaid, en, el] of cases) {
    const n = reminder({ players_clause: 'in', players_count: players, paid_clause: 'unpaid', paid_count: unpaid });
    strictEqual(notificationText(n, 'en').body, en);
    strictEqual(notificationText(n, 'el').body, el);
  }
});

Deno.test('a null clause is nothing; a clause with no word is its code', () => {
  strictEqual(notificationText(reminder({ players_clause: 'in', players_count: 6, paid_clause: null }), 'el').body, 'Kato στις 20:00. Συμμετέχουν 6.');
  strictEqual(notificationText(reminder({ players_clause: 'in', players_count: 6 }), 'en').body, 'Kato at 20:00. 6 in.');
  strictEqual(notificationText(reminder({ players_clause: 'in', players_count: 6, paid_clause: 'half' }), 'en').body, 'Kato at 20:00. 6 inhalf.');
});

Deno.test('tenths have one decimal and the language\'s separator', () => {
  const n = (rating_tenths: unknown) => ({
    type: 'premium_offers',
    title: 'x',
    body: 'y',
    data: { words: 'values', area: 'Kato', format_code: '5-a-side', rating_tenths },
  });
  const rating = (text: string) => /\(([^)]*)\)/.exec(text)![1];
  deepStrictEqual([70, 75, 100, 5, 0].map((t) => rating(notificationText(n(t), 'en').body)), ['7.0', '7.5', '10.0', '0.5', '0.0']);
  deepStrictEqual([70, 75, 100, 5, 0].map((t) => rating(notificationText(n(t), 'el').body)), ['7,0', '7,5', '10,0', '0,5', '0,0']);
  strictEqual(rating(notificationText(n(7.5), 'el').body), '7.5');
  strictEqual(rating(notificationText(n(null), 'el').body), '');
});

Deno.test('a day word with no words (any day but today or tomorrow) shows the stored English', () => {
  const n = { type: 'motm_vote_open', title: 'Man of the match', body: 'Stored English.', data: { words: 'values', variant: 'Saturday', time: '20:00' } };
  deepStrictEqual(notificationText(n, 'el'), { title: 'Man of the match', body: 'Stored English.' });
  const r = { type: 'match_reminder_24h', title: 'Game Saturday', body: 'Stored.', data: { words: 'values', variant: 'Saturday_no_venue' } };
  deepStrictEqual(notificationText(r, 'el'), { title: 'Game Saturday', body: 'Stored.' });
});

Deno.test('every weekday code has words, with its article in Greek', () => {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const el = ['τη Δευτέρα', 'την Τρίτη', 'την Τετάρτη', 'την Πέμπτη', 'την Παρασκευή', 'το Σάββατο', 'την Κυριακή'];
  days.forEach((day, i) => {
    const n = { type: 'followed_team_opponent_wanted', title: 'x', body: 'y', data: { words: 'values', team: 'K', on_weekday_code: day } };
    strictEqual(notificationText(n, 'en').body, `K want an opponent on ${day[0].toUpperCase()}${day.slice(1)}.`);
    strictEqual(notificationText(n, 'el').body, `Η ομάδα K ψάχνει αντίπαλη ομάδα για ${el[i]}.`);
  });
});

Deno.test('every streak badge has words, the English as streak_badge_levels.label', () => {
  const badges = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'champion'];
  const en = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion'];
  const el = ['Χάλκινο', 'Ασημένιο', 'Χρυσό', 'Πλατινένιο', 'Διαμαντένιο', 'Κορυφαίο'];
  badges.forEach((badge, i) => {
    const n = { type: 'streak_badge', title: 'x', body: 'y', data: { words: 'values', badge, streak_badge_code: badge } };
    strictEqual(notificationText(n, 'en').body, `You've earned the ${en[i]} streak badge`);
    strictEqual(notificationText(n, 'el').body, `Κέρδισες το ${el[i]} σήμα σερί`);
  });
});

// ---- N4c-1d: three more date styles and durations ----

const DATE_KINDS = /(^day$|_day$|_fullday$|_padday$|_longdate$)/;

Deno.test('each date style is word for word as to_char writes it in English, never padded in Greek', () => {
  const moved = (game_fullday: string) => ({
    type: 'booking_pitch_moved', title: 'x', body: 'y',
    data: { words: 'values', pitches: 'P1', venue: 'Kato', game_fullday, time: '20:00' },
  });
  // 'FMDay DD Mon': the full weekday, a padded day and the short month.
  strictEqual(notificationText(moved('2026-12-05'), 'en').body, 'Your game at Kato on Saturday 05 Dec at 20:00 is now on P1. Everything else stays the same.');
  strictEqual(notificationText(moved('2026-12-05'), 'el').body, 'Ο αγώνας σου στο Kato, Σάββατο 5 Δεκ στις 20:00 άλλαξε γήπεδο: P1. Όλα τα άλλα μένουν ίδια.');
  strictEqual(notificationText(moved('2026-12-15'), 'en').title, 'Your game moved to P1');
  // 'Dy DD Mon': the short weekday and a padded day.
  const invite = (game_padday: string) => ({
    type: 'booking_invite', title: 'x', body: 'y',
    data: { words: 'values', inviter: 'M', venue: 'Kato', game_padday, time: '09:00' },
  });
  strictEqual(notificationText(invite('2026-05-08'), 'en').body, 'M invited you to play at Kato on Fri 08 May at 09:00.');
  strictEqual(notificationText(invite('2026-05-08'), 'el').body, 'M σε κάλεσε να παίξεις στο Kato, Παρ 8 Μαΐ στις 09:00.');
  strictEqual(notificationText(invite('2026-12-15'), 'en').body, 'M invited you to play at Kato on Tue 15 Dec at 09:00.');
  // 'FMDay FMDD FMMonth': nothing padded, the full month (genitive in Greek).
  const closed = (game_longdate: string) => ({
    type: 'venue_closed_new_bookings', title: 'x', body: 'y',
    data: { words: 'values', venue: 'Kato', game_longdate, time: '20:00' },
  });
  strictEqual(notificationText(closed('2026-05-09'), 'en').body, 'Your game on Saturday 9 May at 20:00 is still on.');
  strictEqual(notificationText(closed('2026-05-09'), 'el').body, 'Ο αγώνας σου, Σάββατο 9 Μαΐου στις 20:00, γίνεται κανονικά.');
});

Deno.test('every long weekday and month has words in both languages', () => {
  const enMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const elMonths = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
  // 1 to 7 March 2027 run Monday to Sunday.
  const enDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const elDays = ['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'];
  const closed = (day: string) => ({ type: 'venue_closed_new_bookings', title: 'x', body: 'y', data: { words: 'values', venue: 'K', game_longdate: day, time: '20:00' } });
  const words = (day: string, language: string) => /on (.*) at|σου, (.*) στις/.exec(notificationText(closed(day), language).body)!.slice(1).find(Boolean);
  enMonths.forEach((month, i) => {
    const day = `2027-${String(i + 1).padStart(2, '0')}-01`;
    strictEqual(words(day, 'en')!.endsWith(` 1 ${month}`), true, day);
    strictEqual(words(day, 'el')!.endsWith(` 1 ${elMonths[i]}`), true, day);
  });
  enDays.forEach((weekday, i) => {
    strictEqual(words(`2027-03-0${i + 1}`, 'en'), `${weekday} ${i + 1} March`);
    strictEqual(words(`2027-03-0${i + 1}`, 'el'), `${elDays[i]} ${i + 1} Μαρτίου`);
  });
});

Deno.test('a duration is as rule_duration_words: whole hours as hours, anything else in minutes', () => {
  const lapsed = (window_minutes: unknown) => ({
    type: 'booking_spot_lapsed', title: 'x', body: 'y',
    data: { words: 'values', window_minutes, venue: 'K', game_fullday: '2026-12-05', time: '20:00' },
  });
  const within = (text: string, word: string) => text.slice(text.indexOf(word) + word.length, text.indexOf(' για ') > 0 ? text.indexOf(' για ') : text.indexOf(' for '));
  const cases: [unknown, string, string][] = [
    [0, '0 minutes', '0 λεπτά'],
    [1, '1 minute', '1 λεπτό'],
    [30, '30 minutes', '30 λεπτά'],
    [60, '1 hour', '1 ώρα'],
    [90, '90 minutes', '90 λεπτά'],
    [120, '2 hours', '2 ώρες'],
    [1440, '24 hours', '24 ώρες'],
  ];
  for (const [minutes, en, el] of cases) {
    strictEqual(within(notificationText(lapsed(minutes), 'en').body, 'within '), en);
    strictEqual(within(notificationText(lapsed(minutes), 'el').body, 'μέσα σε '), el);
  }
  // Not a number of minutes: shown as it is, as any other value.
  strictEqual(within(notificationText(lapsed(null), 'en').body, 'within '), '');
});

Deno.test('a saved search slot takes its plural from its minutes', () => {
  const slot = (minutes: number) => ({
    type: 'saved_search_match', title: 'x', body: 'y',
    data: { words: 'values', variant: 'slot', venue: 'K', notice_longdate: '2026-12-05', time: '20:00', format: '5-a-side', minutes },
  });
  strictEqual(notificationText(slot(1), 'en').body, 'K, Saturday 5 December at 20:00: 5-a-side for 1 minutes.');
  strictEqual(notificationText(slot(1), 'el').body, 'K, Σάββατο 5 Δεκεμβρίου στις 20:00: 5x5 για 1 λεπτό.');
  strictEqual(notificationText(slot(60), 'el').body, 'K, Σάββατο 5 Δεκεμβρίου στις 20:00: 5x5 για 60 λεπτά.');
});

Deno.test('no fixture carries the same date in two styles: at most one date value each', () => {
  for (const f of FIXTURES) {
    // saved_search_match and (N4c-1f) venue_daily_summary kept the day their
    // data always had; the words use notice_longdate.
    const kept = new Set(['saved_search_match', 'venue_daily_summary']);
    // booking_moved (PR 521, PR 522) also stores the day it moved from, was_padday,
    // for the booking's history; its words show only the new day.
    const dates = Object.keys(f.data).filter(
      (k) => DATE_KINDS.test(k) && !(k === 'day' && kept.has(f.type)) && !(k === 'was_padday' && f.type === 'booking_moved'),
    );
    strictEqual(dates.length <= 1, true, `${f.name}: ${dates.join(', ')}`);
  }
});

// N4c-1e: a clause's words may hold the notification's other values.
Deno.test('a clause holds the other values, in each language; the old clauses are unchanged', () => {
  const n = {
    type: 'booking_cancelled', title: 'x', body: 'y',
    data: { words: 'values', variant: 'by_booker', outcome_clause: 'refund_card_cash', card_cents: 123450, cash_cents: 300,
            back_cents: 123450, credit_cents: 0, venue: 'K', game_fullday: '2026-12-05', time: '20:00' },
  };
  strictEqual(notificationText(n, 'en').body,
    'The booker cancelled your game at K on Saturday 05 Dec at 20:00. You get €1234.50 back to your card. K hands back €3.00 in cash.');
  strictEqual(notificationText(n, 'el').body,
    'Το άτομο που έκανε την κράτηση ακύρωσε τον αγώνα σου στο K, Σάββατο 5 Δεκ στις 20:00. '
    + `Παίρνεις πίσω 1.234,50${String.fromCharCode(0xa0)}€ στην κάρτα σου. Το γήπεδο K σου επιστρέφει 3,00${String.fromCharCode(0xa0)}€ σε μετρητά.`);
  // A clause's {count} still comes from its own count, whatever else data holds.
  const r = reminder({ players_clause: 'in', players_count: 3, count: 9, amount_cents: 100 });
  strictEqual(notificationText(r, 'en').body, 'Kato at 20:00. 3 in.');
});

Deno.test('booking_cancelled with nothing to give back keeps today\'s trailing space', () => {
  const n = {
    type: 'booking_cancelled', title: 'x', body: 'y',
    data: { words: 'values', variant: 'by_venue_no_amount', venue: 'K', game_fullday: '2026-12-05', time: '20:00' },
  };
  strictEqual(notificationText(n, 'en').body, 'K cancelled your game at K on Saturday 05 Dec at 20:00. ');
});

// N4c-FMT: a game format shows through push.formats, as the app's
// gameFormatLabel does: «5x5» in Greek, English word for word as stored.
Deno.test('every push word with {format} has a format case', () => {
  const withFormat = Object.entries(NOTIFICATION_WORDS.en).filter(([, w]) => w.includes('{format}')).map(([k]) => `push.${k}`);
  deepStrictEqual(withFormat.sort(), FORMAT_CASES.map((c) => c.key).sort());
});

for (const c of FORMAT_CASES) {
  Deno.test(`${c.key}: the format in English (as stored), no language and Greek`, () => {
    for (const [stored, en, el] of FORMAT_WORDS) {
      const n = { type: c.type, title: 'x', body: 'y', data: { ...c.data, [c.name]: stored } };
      strictEqual(notificationText(n, 'en').body, c.en(en));
      strictEqual(notificationText(n, null).body, c.en(en));
      strictEqual(notificationText(n, 'el').body, c.el(el));
      strictEqual(c.en(en), c.en(stored), 'the English is the stored value');
    }
  });

  Deno.test(`${c.key}: '5' and 5 read as the same words`, () => {
    for (const value of ['5', 5]) {
      const n = { type: c.type, title: 'x', body: 'y', data: { ...c.data, [c.name]: value } };
      strictEqual(notificationText(n, 'en').body, c.en('5-a-side'));
      strictEqual(notificationText(n, 'el').body, c.el('5x5'));
    }
  });

  Deno.test(`${c.key}: a value that isn't a game format shows exactly as stored, a null as nothing`, () => {
    for (const value of NOT_FORMATS) {
      const n = { type: c.type, title: 'x', body: 'y', data: { ...c.data, [c.name]: value } };
      strictEqual(notificationText(n, 'en').body, c.en(String(value)));
      strictEqual(notificationText(n, 'el').body, c.el(String(value)));
    }
    const none = { type: c.type, title: 'x', body: 'y', data: { ...c.data, [c.name]: null } };
    strictEqual(notificationText(none, 'el').body, c.el(''));
  });
}

Deno.test('a "format" value on any other type changes nothing: its words, or its stored text, as before', () => {
  const formatTypes = new Set(FORMAT_CASES.map((c) => c.type));
  for (const f of FIXTURES.filter((x) => !formatTypes.has(x.type))) {
    for (const value of ['5', 5, '5-a-side', 'csv']) {
      const data = { ...f.data, format: value, format_code: value };
      const n = { type: f.type, title: f.title, body: f.body, data };
      deepStrictEqual(notificationText(n, 'en'), f.en, f.name);
      deepStrictEqual(notificationText(n, 'el'), f.el, f.name);
    }
  }
  // Old-style (no marker), even of a format type: the stored text.
  const old = { type: 'squad_post', title: 'Looking for players', body: 'M needs players — 5-a-side at V, Sat 18:00', data: { format: '5' } };
  deepStrictEqual(notificationText(old, 'el'), { title: old.title, body: old.body });
});

Deno.test('a format type reads only the value name its writer stores', () => {
  // squad_post stores format_code: a stray plain "format" is not its format.
  const n = { type: 'squad_post', title: 'x', body: 'y', data: { ...FORMAT_CASES[1].data, format: '5-a-side', format_code: 'f' } };
  strictEqual(notificationText(n, 'el').body, FORMAT_CASES[1].el('f'));
  // saved_search_match stores format: a stray format_code is not its format.
  const s = { type: 'saved_search_match', title: 'x', body: 'y', data: { ...FORMAT_CASES[8].data, format: 'f', format_code: '5-a-side' } };
  strictEqual(notificationText(s, 'el').body, FORMAT_CASES[8].el('f'));
});

// Spec 13 "Moving bookings" (13 December): the two move notifications.
Deno.test('booking_moved: a single-digit day is padded in English as to_char DD writes it, never in Greek', () => {
  const n = {
    type: 'booking_moved', title: 'Your booking was moved', body: 'stored',
    data: { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-06', time: '09:00', pitches: 'Pitch 1 + 2' },
  };
  strictEqual(notificationText(n, 'en').body, 'Your booking was moved: Sun 06 Dec, 09:00, Pitch 1 + 2');
  strictEqual(notificationText(n, 'el').body, 'Η κράτησή σου μετακινήθηκε: Κυρ 6 Δεκ, 09:00, Pitch 1 + 2');
});

Deno.test('the move notifications show the stored English when a value they need is missing', () => {
  const stored = { title: 'Stored title', body: 'Stored body' };
  const moved = { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-13', time: '19:00', pitches: 'Pitch 2' };
  // PR 521 as first written: game_fullday, not game_padday.
  const { game_padday: _day, ...fullday } = moved;
  for (const data of [{ ...fullday, game_fullday: '2026-12-13' }, { ...moved, time: null }, { ...moved, pitches: undefined }]) {
    for (const language of ['en', 'el']) {
      deepStrictEqual(notificationText({ type: 'booking_moved', ...stored, data }, language), stored);
    }
  }
  const pay = { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-13', time: '19:00', amount_cents: 4180, pay_by_time: '16:05' };
  const { pay_by_time: _time, ...noTime } = pay;
  for (const data of [noTime, { ...pay, amount_cents: '41.80' }, { ...pay, amount_cents: null }]) {
    for (const language of ['en', 'el']) {
      deepStrictEqual(notificationText({ type: 'booking_move_pay_difference', ...stored, data }, language), stored);
    }
  }
});
