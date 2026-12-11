// N4: the words helper. English and Greek, English for any missing word,
// {placeholders} in both, i18next count plurals (Greek has its own forms),
// and following the phone's language when Futty comes back to the front.
import { AppState, type AppStateStatus } from 'react-native';

let mockTag = 'en-GB';
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: mockTag, languageCode: mockTag.slice(0, 2) }] }));

const listeners: ((state: AppStateStatus) => void)[] = [];
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  listeners.push(listener as (state: AppStateStatus) => void);
  return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
});

jest.mock('@/lib/auth-storage', () => {
  const map = new Map<string, string>();
  return {
    authStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  };
});

// Loaded after the mocks above, as the app loads it at start.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { currentLanguage, i18n, languageChoice, setLanguage, syncLanguageWithPhone, t } = require('@/lib/i18n') as typeof import('@/lib/i18n');

const comeBackToFront = () => listeners.forEach((l) => l('active'));
const goToBackground = () => listeners.forEach((l) => l('background'));

afterEach(async () => {
  mockTag = 'en-GB';
  await i18n.changeLanguage('en');
});

describe('t()', () => {
  it('starts in the phone’s language, ready before anything renders', () => {
    expect(i18n.isInitialized).toBe(true);
    expect(currentLanguage()).toBe('en');
    expect(t('settings.title')).toBe('Settings');
  });

  it('gives the Greek word when Futty is in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(t('settings.title')).toBe('Ρυθμίσεις');
    expect(currentLanguage()).toBe('el');
  });

  it('falls back to English for a word the Greek file doesn’t have', async () => {
    i18n.addResource('en', 'translation', 'test.onlyEnglish', 'Only in English');
    await i18n.changeLanguage('el');
    expect(t('test.onlyEnglish')).toBe('Only in English');
  });

  it('fills {placeholders} in both languages, without escaping', async () => {
    expect(t('security.lockWith', { method: 'Face ID' })).toBe('Lock with Face ID');
    expect(t('followFutty.a11yHandle', { site: 'Instagram', handle: '@futty' })).toBe('Follow Futty on Instagram, @futty');
    await i18n.changeLanguage('el');
    expect(t('security.lockWith', { method: 'Face ID' })).toBe('Κλείδωμα με Face ID');
    expect(t('notificationSettings.changeFailed', { label: 'A & B' })).toBe('Το «A & B» δεν άλλαξε. Δοκίμασε ξανά.');
  });

  it('uses i18next count plurals with each language’s own forms', async () => {
    i18n.addResources('en', 'translation', { 'test.players_one': '{count} player', 'test.players_other': '{count} players' });
    i18n.addResources('el', 'translation', { 'test.players_one': '{count} παίκτης', 'test.players_other': '{count} παίκτες' });
    expect(t('test.players', { count: 1 })).toBe('1 player');
    expect(t('test.players', { count: 3 })).toBe('3 players');
    await i18n.changeLanguage('el');
    expect(t('test.players', { count: 1 })).toBe('1 παίκτης');
    expect(t('test.players', { count: 0 })).toBe('0 παίκτες');
  });
});

describe('following the phone’s language', () => {
  it.each([
    ['el-GR', 'el'],
    ['el-CY', 'el'],
    ['en-GB', 'en'],
    ['fr-FR', 'en'],
    ['de-DE', 'en'],
  ])('a phone in %s shows %s', (tag, language) => {
    mockTag = tag;
    expect(syncLanguageWithPhone()).toBe(language);
    expect(i18n.language).toBe(language);
  });

  it('switches when Futty comes back to the front after the language changed in the background', () => {
    goToBackground();
    mockTag = 'el-GR';
    expect(i18n.language).toBe('en');
    comeBackToFront();
    expect(i18n.language).toBe('el');
    expect(t('help.title')).toBe('Βοήθεια');
  });

  it('doesn’t switch when nothing changed, nor while in the background', () => {
    const change = jest.spyOn(i18n, 'changeLanguage');
    comeBackToFront();
    mockTag = 'el-GR';
    goToBackground();
    expect(change).not.toHaveBeenCalled();
    change.mockRestore();
  });
});

// LANGUAGE (Panos, 11 December): Settings › Language. A fixed choice switches
// the whole app at once and is never overwritten by the phone's language.
describe('the choice in Settings › Language', () => {
  afterEach(() => {
    setLanguage('phone');
  });

  it('starts on Same as the phone', () => {
    expect(languageChoice()).toBe('phone');
  });

  it('choosing English switches at once and sticks when Futty comes back to the front on a Greek phone', () => {
    mockTag = 'el-GR';
    syncLanguageWithPhone();
    expect(currentLanguage()).toBe('el');

    setLanguage('en');
    expect(currentLanguage()).toBe('en');
    expect(t('settings.title')).toBe('Settings');
    expect(languageChoice()).toBe('en');

    goToBackground();
    comeBackToFront();
    expect(syncLanguageWithPhone()).toBe('en');
    expect(currentLanguage()).toBe('en');
  });

  it('choosing Greek on an English phone switches at once', () => {
    setLanguage('el');
    expect(currentLanguage()).toBe('el');
    expect(t('settings.title')).toBe('Ρυθμίσεις');
    comeBackToFront();
    expect(currentLanguage()).toBe('el');
  });

  it('choosing Same as the phone follows the phone again, now and when it changes', () => {
    mockTag = 'el-GR';
    setLanguage('en');
    setLanguage('phone');
    expect(languageChoice()).toBe('phone');
    expect(currentLanguage()).toBe('el');

    goToBackground();
    mockTag = 'en-GB';
    comeBackToFront();
    expect(currentLanguage()).toBe('en');
  });
});
