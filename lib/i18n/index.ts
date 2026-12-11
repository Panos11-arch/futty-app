// Futty's words in English and Greek (N4). Every word on a translated screen
// lives in en.json and el.json under the same key; a key missing from the
// Greek file shows the English (fallbackLng). Placeholders are written
// {name}, as in the specs. Plurals use i18next's count forms
// (key_one / key_other), never a plural built in code: Greek has its own.
//
// The language (lib/language.ts): the one fixed in Settings › Language, or
// the phone's with «Όπως το τηλέφωνο» (Same as the phone, the default).
// LANGUAGE (Panos, 11 December) replaces N4 decision 2, "no language switch in
// the app". Read once here when the app starts, again whenever the app comes
// back to the front (a fixed choice is never overwritten by the phone), and
// at once when the player picks one in Settings (setLanguage below): the
// whole app re-renders in it without a restart.
// components/language-sync.tsx saves it on the player's profile.
//
// Plurals need Intl.PluralRules, which the phone's JavaScript engine (Hermes)
// may not have. The polyfill below fills it in only when it's missing or
// incomplete, before i18next starts (N4b decision C, Panos, 7 December).
import 'intl-pluralrules';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { AppState } from 'react-native';

import { deviceLanguage, languageChoice, setLanguageChoice, type Language, type LanguageChoice } from '@/lib/language';

import el from './el.json';
import en from './en.json';

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, el: { translation: el } },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  supportedLngs: ['en', 'el'],
  // Bundled words: ready before the first screen renders.
  initAsync: false,
  interpolation: { escapeValue: false, prefix: '{', suffix: '}' },
  returnNull: false,
  react: { useSuspense: false },
});

/** A word outside a component (lib/ helpers). Screens use useTranslation(). */
export const t = i18n.t.bind(i18n);

/** Screens import it from here, so importing it always starts i18n first. */
export { useTranslation } from 'react-i18next';

/** The language Futty shows now. */
export function currentLanguage(): Language {
  return i18n.language === 'el' ? 'el' : 'en';
}

/** Re-reads the language (a fixed choice wins over the phone) and switches only when it changed. */
export function syncLanguageWithPhone(): Language {
  const next = deviceLanguage();
  if (i18n.language !== next) void i18n.changeLanguage(next);
  return next;
}

/** The choice in Settings › Language. */
export { languageChoice, type LanguageChoice };

/** Settings › Language: stores the choice on this phone and switches the app at once. */
export function setLanguage(choice: LanguageChoice): Language {
  setLanguageChoice(choice);
  return syncLanguageWithPhone();
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') syncLanguageWithPhone();
});
