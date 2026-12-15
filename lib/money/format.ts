// Display helpers for amounts the server returns. The app never computes a
// price, fee or total (docs/specs/13-payments-bookings.md, "Server-side
// checks"): every amount here comes from Futty's server, in integer cents,
// and is only formatted for the screen. The money maths itself is in
// supabase/migrations/*_pay_modes_money.sql and
// supabase/functions/_shared/money.ts.
//
// N4b decision A (Panos, 7 December): on a Greek phone amounts are written
// the Greek way, with a dot every three digits from 1.000 up: "6,45 €",
// "1.234,50 €" (thousands: Panos, 7 December). English stays "€6.45" and
// "€1234.50", with no thousands separator. The space before € is
// non-breaking, so an amount never wraps onto two lines. Only the text
// changes: the cents are the server's, untouched. The CSV files keep
// formatEurosPlain, with no separator (N4b decision 2).
import { currentLanguage } from '@/lib/i18n';

const NBSP = '\u00A0';

// Sign, whole euros and two cent digits, worked out on whole cents (no
// floating point).
function euroParts(cents: number) {
  const abs = Math.abs(cents);
  return { sign: cents < 0 ? '-' : '', euros: String(Math.floor(abs / 100)), cents: String(abs % 100).padStart(2, '0') };
}

/** The amount with the euro sign placed for the app's language; `withCents`
 *  false leaves the cents off. Greek '1.234,50 €', English '€1234.50'. */
function withEuroSign(cents: number, withCents: boolean, language: string = currentLanguage()): string {
  const parts = euroParts(cents);
  if (language === 'el') {
    // A dot before every group of three digits, counted from the right.
    const euros = parts.euros.replace(/\B(?=(\d{3})+$)/g, '.');
    return `${parts.sign}${euros}${withCents ? `,${parts.cents}` : ''}${NBSP}€`;
  }
  return `${parts.sign}€${parts.euros}${withCents ? `.${parts.cents}` : ''}`;
}

/** 680 -> '€6.80' in English, '6,80 €' in Greek; 123450 -> '€1234.50',
 *  '1.234,50 €'. Integer cents only. */
export function formatEuros(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error('formatEuros takes integer cents');
  return withEuroSign(cents, true);
}

/** formatEuros in a given language, whatever the app's language: the Greek
 *  Terms always read '0,50 €', the English Terms '€0.50'. Integer cents only. */
export function formatEurosIn(cents: number, language: 'en' | 'el'): string {
  if (!Number.isInteger(cents)) throw new Error('formatEuros takes integer cents');
  return withEuroSign(cents, true, language);
}

/** 1200 -> '€12' ('12 €'): whole euros drop the cents; 1250 -> '€12.50'
 *  ('12,50 €'); 123400 -> '€1234' ('1.234 €'). Integer cents only. */
export function formatEurosShort(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error('formatEuros takes integer cents');
  return withEuroSign(cents, cents % 100 !== 0);
}

/** 680 -> '6.80', -600 -> '-6.00': euros with two decimals, no symbol and no
 *  thousands separator, for a CSV a spreadsheet reads as numbers. Integer
 *  cents only. */
export function formatEurosPlain(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error('formatEurosPlain takes integer cents');
  const { sign, euros, cents: rest } = euroParts(cents);
  return `${sign}${euros}.${rest}`;
}

/** 6000 -> '60.00' in English, '60,00' in Greek: an amount to type over (a
 *  walk-in's price), with the language's decimal mark and no € or thousands
 *  mark, so parseEurosInput reads it back as the same cents (bug hunt 15
 *  December). Integer cents only. */
export function formatEurosInput(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error('formatEurosInput takes integer cents');
  const { sign, euros, cents: rest } = euroParts(cents);
  return `${sign}${euros}${currentLanguage() === 'el' ? ',' : '.'}${rest}`;
}

// Up to 5 euro digits, then optionally a point or comma and 1-2 cent digits.
const EURO_INPUT = /^€?\s*(\d{1,5})(?:[.,](\d{1,2}))?$/;

/** '6,50' -> 650: what staff type as a walk-in or phone booking's price
 *  (spec 13, "Venue dashboard": staff may change the venue's price; that
 *  money never goes through Futty). Read from the digits as whole cents,
 *  never through a floating-point number. Null when it isn't an amount. */
export function parseEurosInput(text: string): number | null {
  const match = EURO_INPUT.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** How a share is paid, from create-share-payment's response: what goes on
 *  the card now and what's paid in cash at the venue (null when nothing). */
export function describeSharePayment({ amountCents, cashCents }: { amountCents: number; cashCents: number }) {
  return {
    byCard: amountCents > 0 ? formatEuros(amountCents) : null,
    inCash: cashCents > 0 ? formatEuros(cashCents) : null,
  };
}
