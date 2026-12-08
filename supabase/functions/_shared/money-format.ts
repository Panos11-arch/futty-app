// N4c-1a: euros in the words the server builds (pushes), with the same rules
// as the app's lib/money/format.ts formatEuros (decisions A and 8, Panos,
// 7 and 8 December): English "€6.45"; Greek "6,45 €", with a dot from 1.000
// up and a non-breaking space before €. Every amount is integer cents from
// our tables; this only writes it.

const NBSP = String.fromCharCode(0xa0);

export function formatEurosFor(cents: number, language: 'en' | 'el'): string {
  if (!Number.isInteger(cents)) throw new Error('formatEurosFor takes integer cents');
  const abs = Math.abs(cents);
  const sign = cents < 0 ? '-' : '';
  const euros = String(Math.floor(abs / 100));
  const rest = String(abs % 100).padStart(2, '0');
  if (language === 'el') return `${sign}${euros.replace(/\B(?=(\d{3})+$)/g, '.')},${rest}${NBSP}€`;
  return `${sign}€${euros}.${rest}`;
}
