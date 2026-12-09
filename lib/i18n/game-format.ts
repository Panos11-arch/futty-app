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
