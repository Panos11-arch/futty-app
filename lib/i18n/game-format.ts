// FMT: a game format in the app's language. English stays "5-a-side"; a
// Greek phone shows «5x5» (Dimitris). Stored values never change: a format
// comes as a '5-a-side' string (bookings, saved searches, leagues), a "5"
// route param, or a DREAM_FORMATS number, and all three read the same
// ui.formats key. A format Futty has no words for shows as it was sent, the
// same fallback as the leagues and venue helpers.
import { t } from '@/lib/i18n';

const SIZES = new Set(['5', '6', '7', '9', '11']);

/** "5-a-side" in English, «5x5» in Greek, from '5-a-side', '5' or 5. */
export function gameFormatLabel(format: string | number): string {
  const sent = String(format);
  const size = /^(\d+)(?:-a-side)?$/.exec(sent)?.[1];
  return size && SIZES.has(size) ? t(`ui.formats.${size}`) : sent;
}

/** The players per side (5 for '5-a-side', '5', 5, «5×5» or «5x5»), or null
 *  for a format without one. */
export function formatSize(format: string | number): number | null {
  const size = /^(\d+)(?:-a-side|\s*[x×]\s*\d+)?$/i.exec(String(format).trim())?.[1];
  return size ? Number(size) : null;
}

/** A sort by player count (5×5, 6×6, 7×7, 9×9, 11×11), never as text: a
 *  format without a size goes last, in text order (WORDS-GREEK-GAMES). */
export function byFormatSize(a: string | number, b: string | number): number {
  const sa = formatSize(a);
  const sb = formatSize(b);
  if (sa !== null && sb !== null && sa !== sb) return sa - sb;
  if (sa === null && sb !== null) return 1;
  if (sa !== null && sb === null) return -1;
  return String(a).localeCompare(String(b));
}
