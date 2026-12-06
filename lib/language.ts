// Which language Futty is in (N4, decision 2): Greek when the phone, or
// Futty's own language in the phone's settings (iPhone: Settings › Futty ›
// Language; Android 13 and later: per-app language), is Greek; English
// otherwise. There is no language switch in the app. lib/i18n uses this for
// every translated word, and Terms and Privacy policy (lib/terms-el.ts) read
// it too, so they always agree.
//
// It reads expo-localization's getLocales() (added in PR 363, which lists
// English and Greek in app.json): the first locale is the app's language
// when one is set for Futty, otherwise the phone's. Intl is the fallback if
// the native module can't be read.
import { getLocales } from 'expo-localization';

export type Language = 'en' | 'el';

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

/** The language Futty uses now, or English when it can't be read. */
export function deviceLanguage(): Language {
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
