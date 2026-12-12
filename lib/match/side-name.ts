// Android bug hunt 12 Dec, bug 18: a pickup's two sides are stored as "Bibs"
// and "Non-bibs" (create_match_for_booking). The stored words stay data; the
// screens show them through sideName, so a Greek phone reads the N4b-5a words
// (match.sides.a/b). Only those two exact defaults are mapped: a team's name
// or any other label shows as it was stored. Called while drawing, so a
// language switch shows at once.
import { t } from '@/lib/i18n';

/** The server's default side labels (create_match_for_booking). */
const STORED_DEFAULTS: Record<string, 'match.sides.a' | 'match.sides.b'> = {
  Bibs: 'match.sides.a',
  'Non-bibs': 'match.sides.b',
};

/** A stored side label in the app's language. */
export function sideName(stored: string): string {
  const key = Object.prototype.hasOwnProperty.call(STORED_DEFAULTS, stored) ? STORED_DEFAULTS[stored] : null;
  return key ? t(key) : stored;
}
