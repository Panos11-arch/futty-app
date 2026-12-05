// Shared PR for N4 (the app in Greek) and R5c (Rate Futty), 5 December:
// i18next and react-i18next (pure JavaScript), expo-localization with
// English and Greek as the app's languages, so people can pick Futty's
// language in the phone's own settings (iPhone: Settings > Futty > Language;
// Android 13 and later: per-app language), and expo-store-review for the
// "Rate Futty" prompt. One new development build covers all of it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo;
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

type Plugin = string | [string, Record<string, unknown>];
const plugins: Plugin[] = app.plugins;

function pluginEntries(name: string): Plugin[] {
  return plugins.filter((p) => (Array.isArray(p) ? p[0] : p) === name);
}

describe('shared PR: translations and the store review prompt', () => {
  it('installs expo-localization and expo-store-review at Expo SDK 55 versions', () => {
    expect(pkg.dependencies['expo-localization']).toMatch(/^~55\./);
    expect(pkg.dependencies['expo-store-review']).toMatch(/^~55\./);
  });

  it('installs i18next and react-i18next (pure JavaScript, no native code)', () => {
    expect(pkg.dependencies.i18next).toMatch(/^\^27\./);
    expect(pkg.dependencies['react-i18next']).toMatch(/^\^18\./);
    expect(() => require.resolve('i18next')).not.toThrow();
    expect(() => require.resolve('react-i18next')).not.toThrow();
  });

  it('lists English and Greek, and only those, as the app languages on iOS and Android', () => {
    const entries = pluginEntries('expo-localization');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual([
      'expo-localization',
      { supportedLocales: { ios: ['en', 'el'], android: ['en', 'el'] } },
    ]);
  });

  it('expo-store-review needs no config plugin', () => {
    expect(pluginEntries('expo-store-review')).toHaveLength(0);
  });
});
