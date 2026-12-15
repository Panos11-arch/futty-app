import { i18n } from '@/lib/i18n';

import {
  describeSharePayment,
  formatEuros,
  formatEurosIn,
  formatEurosInput,
  formatEurosPlain,
  formatEurosShort,
  parseEurosInput,
} from './format';

// What staff type as a walk-in's price (docs/specs/13-payments-bookings.md
// "Venue dashboard"): read as whole cents from the digits, never through a
// floating-point number.
describe('parseEurosInput', () => {
  it.each([
    ['50', 5000],
    ['6.5', 650],
    ['6.50', 650],
    ['6,50', 650],
    ['€45', 4500],
    ['€ 45.00', 4500],
    ['  40.10 ', 4010],
    ['0', 0],
    ['0.05', 5],
    ['0.29', 29],
    ['1.13', 113],
    ['99999.99', 9999999],
  ])('%s is %i cents', (text, cents) => {
    expect(parseEurosInput(text)).toBe(cents);
  });

  it.each(['', '   ', 'abc', '6.505', '-5', '6..5', '6.', '.5', '1 000', '100000', '6€'])(
    '%s is not an amount',
    (text) => {
      expect(parseEurosInput(text)).toBeNull();
    },
  );
});

// Bug hunt 15 December (venue 2): the walk-in price field showed «60.00» in
// the Greek app, under «Η τιμή σου είναι 60,00 €». A typed amount is written
// with the language's decimal mark, no € and no thousands mark, and reads
// back as the same cents with either mark.
describe('formatEurosInput', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['en', 6000, '60.00'],
    ['en', 4550, '45.50'],
    ['en', 5, '0.05'],
    ['en', 123456, '1234.56'],
    ['el', 6000, '60,00'],
    ['el', 4550, '45,50'],
    ['el', 5, '0,05'],
    ['el', 123456, '1234,56'],
  ])('%s: %i cents is %s', async (language, cents, text) => {
    await i18n.changeLanguage(language);
    expect(formatEurosInput(cents)).toBe(text);
    expect(parseEurosInput(text)).toBe(cents);
  });

  it('takes integer cents only', () => {
    expect(() => formatEurosInput(1.5)).toThrow('formatEurosInput takes integer cents');
  });
});

describe('formatEurosPlain', () => {
  it.each([
    [680, '6.80'],
    [6550, '65.50'],
    [5, '0.05'],
    [0, '0.00'],
    [-600, '-6.00'],
    [-5, '-0.05'],
    [123456, '1234.56'],
  ])('%i cents is %s', (cents, text) => {
    expect(formatEurosPlain(cents)).toBe(text);
  });

  it('only takes whole cents', () => {
    expect(() => formatEurosPlain(0.5)).toThrow('formatEurosPlain takes integer cents');
  });
});

describe('formatEuros', () => {
  it.each([
    [680, '€6.80'],
    [691, '€6.91'],
    [6550, '€65.50'],
    [6495, '€64.95'],
    [80, '€0.80'],
    [5, '€0.05'],
    [0, '€0.00'],
    [-100, '-€1.00'],
  ])('%i cents is %s', (cents, text) => {
    expect(formatEuros(cents)).toBe(text);
  });

  it('only takes whole cents', () => {
    expect(() => formatEuros(6.8)).toThrow('formatEuros takes integer cents');
    expect(() => formatEuros(Number.NaN)).toThrow('formatEuros takes integer cents');
  });
});

// N4b decision A (Panos, 7 December): Greek style on a Greek phone, with a
// dot every three digits from 1.000 up (Panos, 7 December). English has no
// thousands separator. A non-breaking space keeps the amount on one line.
describe('formatEuros on a Greek phone', () => {
  const NBSP = '\u00A0';
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    [0, '€0.00', `0,00${NBSP}€`],
    [5, '€0.05', `0,05${NBSP}€`],
    [645, '€6.45', `6,45${NBSP}€`],
    [99950, '€999.50', `999,50${NBSP}€`],
    [99999, '€999.99', `999,99${NBSP}€`],
    [100000, '€1000.00', `1.000,00${NBSP}€`],
    [123450, '€1234.50', `1.234,50${NBSP}€`],
    [1234560, '€12345.60', `12.345,60${NBSP}€`],
    [123456789, '€1234567.89', `1.234.567,89${NBSP}€`],
    [-680, '-€6.80', `-6,80${NBSP}€`],
    [-100000, '-€1000.00', `-1.000,00${NBSP}€`],
  ])('%i cents: %s in English, %s in Greek', async (cents, en, el) => {
    expect(formatEuros(cents)).toBe(en);
    await i18n.changeLanguage('el');
    expect(formatEuros(cents)).toBe(el);
  });

  it('the Greek separator is a non-breaking space (0xA0)', async () => {
    await i18n.changeLanguage('el');
    expect(formatEuros(645).charCodeAt(4)).toBe(0xa0);
  });

  it('the CSV amounts stay as they are, with no separator (N4b decision 2)', async () => {
    await i18n.changeLanguage('el');
    expect(formatEurosPlain(123450)).toBe('1234.50');
    expect(formatEurosPlain(-1234560)).toBe('-12345.60');
  });

  it('describeSharePayment follows the language', async () => {
    await i18n.changeLanguage('el');
    expect(describeSharePayment({ amountCents: 80, cashCents: 600 })).toEqual({ byCard: `0,80${NBSP}€`, inCash: `6,00${NBSP}€` });
  });
});

describe('formatEurosShort', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    [1200, '€12', '12\u00A0€'],
    [1250, '€12.50', '12,50\u00A0€'],
    [0, '€0', '0\u00A0€'],
    [-500, '-€5', '-5\u00A0€'],
    [123400, '€1234', '1.234\u00A0€'],
    [123450, '€1234.50', '1.234,50\u00A0€'],
    [-100000, '-€1000', '-1.000\u00A0€'],
  ])('%i cents: whole euros drop the cents', async (cents, en, el) => {
    expect(formatEurosShort(cents)).toBe(en);
    await i18n.changeLanguage('el');
    expect(formatEurosShort(cents)).toBe(el);
  });

  it('only takes whole cents', () => {
    expect(() => formatEurosShort(1.5)).toThrow('formatEuros takes integer cents');
  });
});

describe('describeSharePayment', () => {
  it('a card share', () => {
    expect(describeSharePayment({ amountCents: 680, cashCents: 0 })).toEqual({ byCard: '€6.80', inCash: null });
  });

  it('a cash player pays the fee by card and the rest at the venue', () => {
    expect(describeSharePayment({ amountCents: 80, cashCents: 600 })).toEqual({ byCard: '€0.80', inCash: '€6.00' });
  });

  it('a Premium cash player pays nothing by card', () => {
    expect(describeSharePayment({ amountCents: 0, cashCents: 600 })).toEqual({ byCard: null, inCash: '€6.00' });
  });
});

describe('formatEurosIn', () => {
  it('formats in the language asked for, whatever the app language', () => {
    expect(formatEurosIn(50, 'el')).toBe('0,50\u00a0€');
    expect(formatEurosIn(123450, 'el')).toBe('1.234,50\u00a0€');
    expect(formatEurosIn(50, 'en')).toBe('€0.50');
  });

  it('only takes whole cents', () => {
    expect(() => formatEurosIn(0.5, 'el')).toThrow('formatEuros takes integer cents');
  });
});
