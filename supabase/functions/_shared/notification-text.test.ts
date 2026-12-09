// N4c-1a: a push's words, built from a notification's type and values in
// the receiver's language (profiles.language; none = English).
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { FIXTURES } from './notification-text.fixtures.ts';
import { hasValueWords, notificationText, pushWords, wordsLanguage } from './notification-text.ts';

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

Deno.test('level and format codes have no words yet, so they show as stored', () => {
  const n = {
    type: 'squad_post',
    title: 'x',
    body: 'y',
    data: { words: 'values', variant: 'opposition_level', team: 'Bibs', level_code: 'Platinum', format_code: '6-a-side', venue: 'Kato', kickoff_weekday: '2026-12-16', time: '20:00' },
  };
  deepStrictEqual(notificationText(n, 'el'), {
    title: 'Ζητείται αντίπαλη ομάδα επιπέδου Platinum',
    body: 'Η ομάδα Bibs ψάχνει αντίπαλη ομάδα επιπέδου Platinum — 6-a-side στο Kato, Τετ 20:00',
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
