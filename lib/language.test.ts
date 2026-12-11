import {
  deviceLanguage,
  LANGUAGE_CHOICE_KEY,
  languageChoice,
  languageFromLocales,
  languageOf,
  phoneLanguage,
  setLanguageChoice,
} from '@/lib/language';

const mockLocales = jest.fn();
jest.mock('expo-localization', () => ({ getLocales: () => mockLocales() }));

const mockStorage = { map: new Map<string, string>(), fail: false };
jest.mock('@/lib/auth-storage', () => {
  const check = () => {
    if (mockStorage.fail) throw new Error('no storage');
  };
  return {
    authStorage: {
      getItem: (k: string) => (check(), mockStorage.map.get(k) ?? null),
      setItem: (k: string, v: string) => (check(), void mockStorage.map.set(k, v)),
      removeItem: (k: string) => (check(), void mockStorage.map.delete(k)),
    },
  };
});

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

// LANGUAGE (Panos, 11 December): Settings › Language. «Όπως το τηλέφωνο» (no
// stored choice) is the default; a fixed English or Greek wins over the phone
// and is stored on this phone only.
describe('the choice in Settings › Language', () => {
  afterEach(() => {
    setLanguageChoice('phone');
    mockLocales.mockReset();
    mockStorage.fail = false;
  });

  it('is «Same as the phone» by default, so nothing changes for anyone', () => {
    mockLocales.mockReturnValue([{ languageTag: 'el-GR', languageCode: 'el' }]);
    expect(languageChoice()).toBe('phone');
    expect(deviceLanguage()).toBe('el');
    expect(phoneLanguage()).toBe('el');
  });

  it('a fixed English wins over a Greek phone, and a fixed Greek over an English one', () => {
    mockLocales.mockReturnValue([{ languageTag: 'el-GR', languageCode: 'el' }]);
    setLanguageChoice('en');
    expect(languageChoice()).toBe('en');
    expect(deviceLanguage()).toBe('en');
    expect(phoneLanguage()).toBe('el');

    mockLocales.mockReturnValue([{ languageTag: 'en-GB', languageCode: 'en' }]);
    setLanguageChoice('el');
    expect(deviceLanguage()).toBe('el');
  });

  it('is stored on the phone, and «Same as the phone» removes it', () => {
    setLanguageChoice('el');
    expect(mockStorage.map.get(LANGUAGE_CHOICE_KEY)).toBe('el');
    setLanguageChoice('phone');
    expect(mockStorage.map.has(LANGUAGE_CHOICE_KEY)).toBe(false);
    expect(languageChoice()).toBe('phone');
  });

  it('follows the phone when the stored value is not a language Futty has', () => {
    mockLocales.mockReturnValue([{ languageTag: 'el-GR', languageCode: 'el' }]);
    mockStorage.map.set(LANGUAGE_CHOICE_KEY, 'fr');
    expect(languageChoice()).toBe('phone');
    expect(deviceLanguage()).toBe('el');
  });

  it('follows the phone when the storage can’t be read, and never throws', () => {
    mockLocales.mockReturnValue([{ languageTag: 'el-GR', languageCode: 'el' }]);
    mockStorage.fail = true;
    expect(() => setLanguageChoice('en')).not.toThrow();
    expect(languageChoice()).toBe('phone');
    expect(deviceLanguage()).toBe('el');
  });
});
