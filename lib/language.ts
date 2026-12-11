// Which language Futty is in.
//
// LANGUAGE (Panos, 11 December; replaces N4 decision 2, "no language switch
// in the app"): Settings › Language offers Ελληνικά, English and «Όπως το
// τηλέφωνο» (Same as the phone), the default. A fixed choice is stored on
// this phone only (Dimitris, 11 December: no profile column, so a new phone
// starts on Same as the phone) and always wins over the phone's language.
//
// Same as the phone: Greek when the phone, or Futty's own language in the
// phone's settings (iPhone: Settings › Futty › Language; Android 13 and
// later: per-app language), is Greek; English otherwise.
//
// lib/i18n uses deviceLanguage() for every translated word, and Terms and
// Privacy policy (lib/terms-el.ts) read it too, so they always agree.
//
// The phone's language comes from expo-localization's getLocales() (added in
// PR 363, which lists English and Greek in app.json): the first locale is the
// app's language when one is set for Futty, otherwise the phone's. Intl is the
// fallback if the native module can't be read.
import { getLocales } from 'expo-localization';

import type { authStorage as AuthStorage } from '@/lib/auth-storage';

export type Language = 'en' | 'el';

/** Settings › Language: a fixed language, or 'phone' to follow the phone. */
export type LanguageChoice = Language | 'phone';

/** 'el' or 'en' while a language is fixed; no key: Same as the phone. */
export const LANGUAGE_CHOICE_KEY = 'futty.language_choice';

/** 'el', 'el-GR', 'el_CY' -> 'el'; anything else -> 'en'. */
export function languageOf(locale: string | null | undefined): Language {
  return /^el(?:$|[-_])/i.test((locale ?? '').trim()) ? 'el' : 'en';
}

type LocaleLike = { languageTag?: string | null; languageCode?: string | null };

/** The first locale decides: Futty's own language, or the phone's. */
export function languageFromLocales(locales: readonly LocaleLike[]): Language {
  const first = locales[0];
  return languageOf(first?.languageTag || first?.languageCode);
}

/** The phone's language (or Futty's own in the phone's settings), English when it can't be read. */
export function phoneLanguage(): Language {
  try {
    return languageFromLocales(getLocales());
  } catch {
    try {
      return languageOf(Intl.DateTimeFormat().resolvedOptions().locale);
    } catch {
      return 'en';
    }
  }
}

/**
 * The phone's synchronous storage (expo-sqlite's localStorage, as
 * lib/theme/settings.ts uses), loaded on first use: read before the first
 * screen renders, so Futty never flashes the phone's language first.
 */
function storage(): typeof AuthStorage | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('@/lib/auth-storage') as { authStorage: typeof AuthStorage }).authStorage ?? null;
  } catch {
    return null;
  }
}

/** The choice in Settings › Language; Same as the phone when none is stored or it can't be read. */
export function languageChoice(): LanguageChoice {
  try {
    const stored = storage()?.getItem(LANGUAGE_CHOICE_KEY) ?? null;
    return stored === 'en' || stored === 'el' ? stored : 'phone';
  } catch {
    return 'phone';
  }
}

/** Stores the choice on this phone. Never throws: a lost choice falls back to the phone. */
export function setLanguageChoice(choice: LanguageChoice) {
  try {
    if (choice === 'phone') storage()?.removeItem(LANGUAGE_CHOICE_KEY);
    else storage()?.setItem(LANGUAGE_CHOICE_KEY, choice);
  } catch {
    // Storage is absent while Expo prerenders the web output, or full.
  }
}

/** The language Futty uses: the fixed choice, otherwise the phone's. */
export function deviceLanguage(): Language {
  const choice = languageChoice();
  return choice === 'phone' ? phoneLanguage() : choice;
}
