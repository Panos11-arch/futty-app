import { deviceLanguage, languageFromLocales, languageOf } from '@/lib/language';

const mockLocales = jest.fn();
jest.mock('expo-localization', () => ({ getLocales: () => mockLocales() }));

describe('languageOf', () => {
  it.each(['el', 'el-GR', 'el-CY', 'el_GR', 'EL-gr'])('reads %s as Greek', (locale) => {
    expect(languageOf(locale)).toBe('el');
  });

  it.each(['en', 'en-GB', 'en-CY', 'de-DE', 'ell', 'tr-CY', '', null, undefined])('reads %s as English', (locale) => {
    expect(languageOf(locale)).toBe('en');
  });
});

describe('languageFromLocales', () => {
  it('uses the first language: the one Futty is set to (per-app language) or the phone’s', () => {
    expect(languageFromLocales([{ languageTag: 'el-GR', languageCode: 'el' }, { languageTag: 'en-GB', languageCode: 'en' }])).toBe('el');
    expect(languageFromLocales([{ languageTag: 'en-GB', languageCode: 'en' }, { languageTag: 'el-GR', languageCode: 'el' }])).toBe('en');
  });

  it.each([
    ['el-CY', 'el'],
    ['en-CY', 'en'],
    ['fr-FR', 'en'],
    ['de-DE', 'en'],
    ['tr-CY', 'en'],
  ])('reads %s as %s', (tag, language) => {
    expect(languageFromLocales([{ languageTag: tag, languageCode: tag.slice(0, 2) }])).toBe(language);
  });

  it('reads the language code when the tag is missing, and English when there is nothing', () => {
    expect(languageFromLocales([{ languageTag: '', languageCode: 'el' }])).toBe('el');
    expect(languageFromLocales([])).toBe('en');
  });
});

describe('deviceLanguage', () => {
  const real = Intl.DateTimeFormat;
  afterEach(() => {
    Intl.DateTimeFormat = real;
    mockLocales.mockReset();
  });

  it('is Greek on a phone (or Futty) set to Greek', () => {
    mockLocales.mockReturnValue([{ languageTag: 'el-GR', languageCode: 'el' }]);
    expect(deviceLanguage()).toBe('el');
  });

  it('is English on a phone set to anything else', () => {
    mockLocales.mockReturnValue([{ languageTag: 'fr-FR', languageCode: 'fr' }]);
    expect(deviceLanguage()).toBe('en');
  });

  it('falls back to Intl when expo-localization can’t be read', () => {
    mockLocales.mockImplementation(() => {
      throw new Error('no native module');
    });
    Intl.DateTimeFormat = (() => ({ resolvedOptions: () => ({ locale: 'el-GR' }) })) as unknown as typeof Intl.DateTimeFormat;
    expect(deviceLanguage()).toBe('el');
  });

  it('is English when nothing can be read', () => {
    mockLocales.mockImplementation(() => {
      throw new Error('no native module');
    });
    Intl.DateTimeFormat = (() => {
      throw new Error('no Intl');
    }) as unknown as typeof Intl.DateTimeFormat;
    expect(deviceLanguage()).toBe('en');
  });
});
