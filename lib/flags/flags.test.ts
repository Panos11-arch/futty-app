// Flags by country code: today's countries and the home nations from
// country-flag-icons (MIT), the countries that no longer exist from
// lib/flags/historical.ts (public domain). An unknown code has no flag.
import * as RECT_SET from 'country-flag-icons/string/3x2';
import * as SQUARE_SET from 'country-flag-icons/string/1x1';

import { countryText, flagName, flagSvg, normalizeFlagCode } from '@/lib/flags';
import { i18n } from '@/lib/i18n';

const SQUARE: Record<string, string> = SQUARE_SET;
const RECT: Record<string, string> = RECT_SET;

const viewBox = (svg: string | null) => svg?.match(/viewBox="([^"]+)"/)?.[1];

describe('normalizeFlagCode', () => {
  it.each([
    ['cy', 'CY'],
    [' gb ', 'GB'],
    ['UK', 'GB'],
    ['GB-ENG', 'GB-ENG'],
    ['gb_eng', 'GB-ENG'],
    ['ENG', 'GB-ENG'],
    ['SCO', 'GB-SCT'],
    ['WAL', 'GB-WLS'],
    ['NIR', 'GB-NIR'],
    ['FRG', 'FRG'],
    ['GDR', 'DD'],
    ['DDR', 'DD'],
    ['URS', 'SU'],
    ['USSR', 'SU'],
    ['YUG', 'YU'],
    ['TCH', 'TCH'],
    ['CSHH', 'TCH'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeFlagCode(input)).toBe(expected);
  });

  it.each([[null], [undefined], [''], ['ZZ'], ['XX'], ['C'], ['CS'], ['GB-XYZ'], ['12'], ['<svg>']])(
    'unknown: %s -> null (never a wrong flag)',
    (input) => {
      expect(normalizeFlagCode(input as string | null | undefined)).toBeNull();
    },
  );
});

describe('flagSvg', () => {
  it('a country: the square drawing for a round flag, the 3:2 one for a rectangle', () => {
    expect(flagSvg('CY', 'round')).toBe(SQUARE.CY);
    expect(flagSvg('CY', 'rect')).toBe(RECT.CY);
    expect(flagSvg('br', 'rect')).toBe(RECT.BR);
  });

  it.each([
    ['ENG', 'GB_ENG'],
    ['SCO', 'GB_SCT'],
    ['WAL', 'GB_WLS'],
    ['NIR', 'GB_NIR'],
  ] as const)('the home nations: %s', (code, key) => {
    expect(flagSvg(code, 'round')).toBe(SQUARE[key]);
    expect(flagSvg(code, 'rect')).toBe(RECT[key]);
    expect(flagSvg(code, 'rect')).not.toBe(RECT.GB);
  });

  it('West Germany flew today\'s German flag; Czechoslovakia today\'s Czech one', () => {
    expect(flagSvg('FRG', 'rect')).toBe(RECT.DE);
    expect(flagSvg('FRG', 'round')).toBe(SQUARE.DE);
    expect(flagSvg('TCH', 'rect')).toBe(RECT.CZ);
    expect(flagSvg('CSHH', 'round')).toBe(SQUARE.CZ);
  });

  it('the Soviet Union: red, with the gold hammer and sickle and star kept whole in both shapes', () => {
    const rect = flagSvg('URS', 'rect');
    expect(rect).toContain('fill="#CC0000"');
    expect(rect).toContain('fill="#FFD700"');
    expect(viewBox(rect)).toBe('0 0 900 600');
    expect(viewBox(flagSvg('SU', 'round'))).toBe('0 0 600 600');
  });

  it('East Germany: black, red and gold with the emblem, centred in both shapes', () => {
    const rect = flagSvg('GDR', 'rect')!;
    expect(rect).toContain('xmlns:xlink');
    expect(rect).toContain('fill="#d00"');
    expect(viewBox(rect)).toBe('50 0 900 600');
    expect(viewBox(flagSvg('DD', 'round'))).toBe('200 0 600 600');
  });

  it('Yugoslavia (1946-1992): blue, white and red with the red star, centred', () => {
    const rect = flagSvg('YUG', 'rect')!;
    expect(rect).toContain('#003893');
    expect(rect).toContain('#de0000');
    expect(rect).toContain('#fcd115');
    expect(viewBox(rect)).toBe('125 0 750 500');
    expect(viewBox(flagSvg('YU', 'round'))).toBe('250 0 500 500');
  });

  it('every rectangle is 3:2 and every round one square, so nothing is stretched', () => {
    for (const code of ['CY', 'GB', 'ENG', 'US', 'NP', 'CH', 'FRG', 'GDR', 'URS', 'YUG', 'TCH']) {
      const [, , rw, rh] = viewBox(flagSvg(code, 'rect'))!.split(' ').map(Number);
      const [, , sw, sh] = viewBox(flagSvg(code, 'round'))!.split(' ').map(Number);
      expect([code, rw / rh]).toEqual([code, 1.5]);
      expect([code, sw / sh]).toEqual([code, 1]);
    }
  });

  it('unknown: null', () => {
    expect(flagSvg('ZZ', 'round')).toBeNull();
    expect(flagSvg(null, 'rect')).toBeNull();
  });
});

describe('flagName', () => {
  it.each([
    ['ENG', 'England'],
    ['SCO', 'Scotland'],
    ['WAL', 'Wales'],
    ['NIR', 'Northern Ireland'],
    ['FRG', 'West Germany'],
    ['GDR', 'East Germany'],
    ['URS', 'Soviet Union'],
    ['YUG', 'Yugoslavia'],
    ['TCH', 'Czechoslovakia'],
    ['ZZ', 'Unknown country'],
    [null, 'Unknown country'],
  ])('%s: %s', (code, name) => {
    expect(flagName(code)).toBe(name);
  });

  it('a country: its English name where the phone knows it, else its code', () => {
    expect(['Cyprus', 'CY']).toContain(flagName('cy'));
  });
});

// N4b-0: on a Greek phone, VoiceOver reads the country in Greek.
describe('flagName on a Greek phone', () => {
  beforeEach(() => i18n.changeLanguage('el'));
  afterEach(() => i18n.changeLanguage('en'));

  it.each([
    ['ENG', 'Αγγλία'],
    ['GDR', 'Ανατολική Γερμανία'],
    ['ZZ', 'Άγνωστη χώρα'],
  ])('%s: %s', (code, name) => {
    expect(flagName(code)).toBe(name);
  });

  it('a country Intl knows: its Greek name', () => {
    expect(['Κύπρος', 'CY']).toContain(flagName('cy'));
    expect(flagName('gr')).not.toBe('Greece');
  });
});

describe('countryText (a footballer’s nationality, WORDS-GREEK-GAMES)', () => {
  const original = Intl.DisplayNames;
  afterEach(async () => {
    Object.defineProperty(Intl, 'DisplayNames', { value: original, configurable: true, writable: true });
    await i18n.changeLanguage('en');
  });

  it('names the country in the language shown, from its code', async () => {
    expect(countryText('Argentina', 'AR')).toBe('Argentina');
    await i18n.changeLanguage('el');
    expect(countryText('Argentina', 'AR')).toBe('Αργεντινή');
    expect(countryText('England', 'GB-ENG')).toBe('Αγγλία');
  });

  it('works without Intl.DisplayNames (Hermes on Android)', async () => {
    // @ts-expect-error: removed for this test, as on a phone that lacks it.
    delete Intl.DisplayNames;
    await i18n.changeLanguage('el');
    expect(['DE', 'AR', 'BR'].map((code) => countryText('x', code))).toEqual(['Γερμανία', 'Αργεντινή', 'Βραζιλία']);
  });

  it('no code, or one lib/flags doesn’t know: the server’s name; nothing at all: null', async () => {
    await i18n.changeLanguage('el');
    expect(countryText('Atlantis', 'ZZ')).toBe('Atlantis');
    expect(countryText('France', null)).toBe('France');
    expect(countryText('France', undefined)).toBe('France');
    expect(countryText(null, null)).toBeNull();
    expect(countryText(null, 'FR')).toBe('Γαλλία');
  });
});
