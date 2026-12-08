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
