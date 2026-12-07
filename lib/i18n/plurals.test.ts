// N4b decision C (Panos, 7 December): Greek and English plurals work even on
// an engine without Intl.PluralRules (Hermes may not have it). lib/i18n loads
// the intl-pluralrules polyfill before i18next starts.
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'el-CY', languageCode: 'el' }] }));

describe('plurals without the engine’s Intl.PluralRules', () => {
  const native = Intl.PluralRules;
  const intl = Intl as { PluralRules?: unknown };

  afterEach(() => {
    intl.PluralRules = native;
    jest.resetModules();
  });

  it('fills in Intl.PluralRules and picks the one / other forms in Greek and English', async () => {
    // As on an engine that lacks it.
    intl.PluralRules = undefined;
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { i18n } = require('@/lib/i18n') as typeof import('@/lib/i18n');

    expect(typeof Intl.PluralRules).toBe('function');
    expect(new Intl.PluralRules('el').select(1)).toBe('one');
    expect(new Intl.PluralRules('el').select(3)).toBe('other');

    i18n.addResource('el', 'translation', 'test.players_one', '{count} παίκτης');
    i18n.addResource('el', 'translation', 'test.players_other', '{count} παίκτες');
    i18n.addResource('en', 'translation', 'test.players_one', '{count} player');
    i18n.addResource('en', 'translation', 'test.players_other', '{count} players');

    await i18n.changeLanguage('el');
    expect(i18n.t('test.players', { count: 1 })).toBe('1 παίκτης');
    expect(i18n.t('test.players', { count: 3 })).toBe('3 παίκτες');
    await i18n.changeLanguage('en');
    expect(i18n.t('test.players', { count: 1 })).toBe('1 player');
    expect(i18n.t('test.players', { count: 0 })).toBe('0 players');
  });

  it('keeps the engine’s own Intl.PluralRules when it is complete', () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/i18n');
    expect(new Intl.PluralRules('el').select(1)).toBe('one');
  });
});
