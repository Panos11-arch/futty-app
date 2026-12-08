// N4c-1a: euros in a push, the same as the app's lib/money/format.ts
// formatEuros (decisions A and 8): "€6.45" in English, "6,45 €" in Greek
// with a dot from 1.000 up and a non-breaking space before €.
import { strictEqual, throws } from 'node:assert/strict';
import { formatEurosFor } from './money-format.ts';

const NBSP = String.fromCharCode(0xa0);

Deno.test('English: €6.45, no thousands separator, as the database writes today', () => {
  strictEqual(formatEurosFor(645, 'en'), '€6.45');
  strictEqual(formatEurosFor(5, 'en'), '€0.05');
  strictEqual(formatEurosFor(123450, 'en'), '€1234.50');
  strictEqual(formatEurosFor(-100, 'en'), '-€1.00');
});

Deno.test('Greek: 6,45 €, a dot from 1.000 up, a non-breaking space before €', () => {
  strictEqual(formatEurosFor(645, 'el'), `6,45${NBSP}€`);
  strictEqual(formatEurosFor(100000, 'el'), `1.000,00${NBSP}€`);
  strictEqual(formatEurosFor(123450, 'el'), `1.234,50${NBSP}€`);
  strictEqual(formatEurosFor(123456789, 'el'), `1.234.567,89${NBSP}€`);
  strictEqual(formatEurosFor(-680, 'el'), `-6,80${NBSP}€`);
});

Deno.test('integer cents only', () => {
  throws(() => formatEurosFor(6.45, 'en'), /integer cents/);
});
