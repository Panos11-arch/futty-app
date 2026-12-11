// A country's real flag from its code, as an SVG string, for
// components/ui/flag.tsx. Never emoji, never a guess: an unknown code has no
// flag.
//
// Today's countries and England, Scotland, Wales and Northern Ireland come
// from country-flag-icons (MIT, by catamphetamine): a square drawing for
// round flags and a 3:2 one for rectangles. Countries footballers played for
// since 1970 that no longer exist come from lib/flags/historical.ts (public
// domain): East Germany, the Soviet Union and Yugoslavia; West Germany and
// Czechoslovakia flew the flags Germany and the Czech Republic fly today.
//
// Codes: ISO 3166-1 alpha-2 (CY, GB, DE), the home nations as GB-ENG,
// GB-SCT, GB-WLS, GB-NIR (or FIFA's ENG, SCO, WAL, NIR), and the old
// countries as FIFA codes (FRG, GDR, URS, YUG, TCH) or their old ISO codes
// (DD, SU, YU, CSHH). "CS" is left out: it meant both Czechoslovakia and
// Serbia and Montenegro.
import * as RECT from 'country-flag-icons/string/3x2';
import * as SQUARE from 'country-flag-icons/string/1x1';

import { HISTORICAL_FLAGS } from '@/lib/flags/historical';
import { currentLanguage, i18n, t } from '@/lib/i18n';

export type FlagShape = 'round' | 'rect';

const ALIASES: Record<string, string> = {
  UK: 'GB',
  ENG: 'GB-ENG',
  SCO: 'GB-SCT',
  WAL: 'GB-WLS',
  NIR: 'GB-NIR',
  BRD: 'FRG',
  GDR: 'DD',
  DDR: 'DD',
  DDDE: 'DD',
  URS: 'SU',
  USSR: 'SU',
  SUHH: 'SU',
  YUG: 'YU',
  YUCS: 'YU',
  CSHH: 'TCH',
};

/** Old countries that flew a flag a country flies today. */
const SAME_FLAG_AS: Record<string, keyof typeof RECT> = { FRG: 'DE', TCH: 'CZ' };

const flagSets = { rect: RECT as Record<string, string>, round: SQUARE as Record<string, string> };

function libraryKey(code: string): string {
  return code.replace('-', '_');
}

/** The code we know the flag of ("GB-ENG", "DD", "FRG"…), or null. */
export function normalizeFlagCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase().replace('_', '-');
  const known = ALIASES[upper] ?? upper;
  if (known in HISTORICAL_FLAGS || known in SAME_FLAG_AS) return known;
  if (!/^[A-Z]{2}(-[A-Z]{3})?$/.test(known)) return null;
  return typeof flagSets.rect[libraryKey(known)] === 'string' ? known : null;
}

/** The flag as an SVG string: square for 'round', 3:2 for 'rect'; null when unknown. */
export function flagSvg(code: string | null | undefined, shape: FlagShape): string | null {
  const known = normalizeFlagCode(code);
  if (!known) return null;
  const historical = HISTORICAL_FLAGS[known as keyof typeof HISTORICAL_FLAGS];
  if (historical) {
    const view = shape === 'round' ? historical.square : historical.rect;
    const xlink = historical.xlink ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';
    return `<svg xmlns="http://www.w3.org/2000/svg"${xlink} viewBox="${view}">${historical.body}</svg>`;
  }
  return flagSets[shape][libraryKey(SAME_FLAG_AS[known] ?? known)] ?? null;
}

const displayNames = new Map<string, { of: (code: string) => string | undefined } | null>();

/** The country's name in the app's language (N4b-0), for screen readers and
 *  the phone field's country list. The words files name it first, under
 *  countries.<code>: the countries Intl doesn't name (or names differently),
 *  and the phone field's countries, so they show on a phone whose engine has
 *  no Intl.DisplayNames (N4b-1a). Then Intl, then the code. */
export function flagName(code: string | null | undefined): string {
  const known = normalizeFlagCode(code);
  if (!known) return t('ui.unknownCountry');
  if (i18n.exists(`countries.${known}`)) return t(`countries.${known}`);
  const language = currentLanguage();
  if (!displayNames.has(language)) {
    try {
      displayNames.set(language, new Intl.DisplayNames([language], { type: 'region' }));
    } catch {
      displayNames.set(language, null);
    }
  }
  return displayNames.get(language)?.of(known) ?? known;
}

/** A footballer's nationality in the language shown now (WORDS-GREEK-GAMES):
 *  flagName from the code, which the words files name for every ISO code even
 *  where the phone has no Intl.DisplayNames; with no code, or one lib/flags
 *  doesn't know, the server's English name, never the bare code. */
export function countryText(name: string | null | undefined, code: string | null | undefined): string | null {
  const known = normalizeFlagCode(code);
  if (!known) return name ?? null;
  const shown = flagName(known);
  return shown === known ? (name ?? shown) : shown;
}
