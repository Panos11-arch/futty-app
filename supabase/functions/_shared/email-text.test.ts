import { strictEqual, throws } from 'node:assert/strict';
import { dateParts, decimalFor, emailWords, weekdayWord } from './email-text.ts';

Deno.test('email words in each language, with their placeholders filled', () => {
  strictEqual(emailWords('en', 'venueWeekly.title', { venue: 'Demo Arena' }), 'Your week at Demo Arena');
  strictEqual(emailWords('el', 'venueWeekly.title', { venue: 'Demo Arena' }), 'Demo Arena: η εβδομάδα σου');
  strictEqual(emailWords('el', 'venueWeekly.rows.wholeWeek'), 'Όλη η εβδομάδα');
});

Deno.test('plural words follow the count, in each language', () => {
  strictEqual(emailWords('el', 'venueWeekly.subject', { venue: 'A', count: 1 }), 'A: η εβδομάδα σου, 1 κράτηση');
  strictEqual(emailWords('el', 'venueWeekly.subject', { venue: 'A', count: 0 }), 'A: η εβδομάδα σου, 0 κρατήσεις');
  strictEqual(emailWords('el', 'venueWeekly.subject', { venue: 'A', count: 57 }), 'A: η εβδομάδα σου, 57 κρατήσεις');
  // Today's English, word for word.
  strictEqual(emailWords('en', 'venueWeekly.subject', { venue: 'A', count: 1 }), 'Your week at A: 1 bookings');
});

Deno.test('a word that does not exist is an error, never an empty line', () => {
  throws(() => emailWords('en', 'venueWeekly.nothing'), /no email word venueWeekly\.nothing/);
});

Deno.test('Cyprus dates in words: weekdays short and long, day, month and year', () => {
  // Monday 7 January 2030.
  strictEqual(weekdayWord('2030-01-07', 'en', 'short'), 'Mon');
  strictEqual(weekdayWord('2030-01-07', 'el', 'short'), 'Δευ');
  strictEqual(weekdayWord('2030-01-11', 'en', 'long'), 'Friday');
  strictEqual(weekdayWord('2030-01-11', 'el', 'long'), 'Παρασκευή');
  const en = dateParts('2030-01-07', 'en');
  strictEqual(`${en.date} ${en.month} ${en.year}`, '7 January 2030');
  const el = dateParts('2030-12-13', 'el');
  strictEqual(`${el.date} ${el.month} ${el.year}`, '13 Δεκεμβρίου 2030');
});

Deno.test('decimals with the language separator', () => {
  strictEqual(decimalFor(4.6, 'en'), '4.6');
  strictEqual(decimalFor(4.6, 'el'), '4,6');
  strictEqual(decimalFor(5, 'el'), '5');
});
