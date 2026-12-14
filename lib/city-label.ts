// City names in Greek (Panos, 14 December): the one helper for every city,
// town or area on screen. Exported as cityLabel from lib/find-match.ts; it
// lives here, with only the words as a dependency, so lib/player-card.ts and
// the leagues' helpers can use it without find-match's server calls.
import { i18n, t } from '@/lib/i18n';

/** One town or area ("Agios Athanasios") by the leagues' city words
 *  (leagues.cities.agios_athanasios); a name the app has no words for stays
 *  as stored. */
function placeName(name: string): string {
  const key = `leagues.cities.${name.trim().toLowerCase().replace(/[\s-]+/g, '_')}`;
  return i18n.exists(key) ? t(key) : name.trim();
}

const CITY_AREA = /^(.+?)\s*\((.+)\)$/;
/** "(unconfirmed)" in venues.city is a note in the data, not a place (Panos,
 *  14 December): it is never shown. */
const DATA_NOTE = /^unconfirmed$/i;

/** A city or town as stored ("Nicosia", or venues.city's "City (Area)", the
 *  area may be "Solea, Nicosia district"), in the language shown: every
 *  part by the leagues' city words, joined by the words files' templates; a
 *  part the app has no words for stays as stored. The server is always sent
 *  its own name (bug hunt 22). */
export function cityLabel(city: string): string {
  const parts = CITY_AREA.exec(city.trim());
  if (!parts) return placeName(city);
  const areas = parts[2]
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a !== '' && !DATA_NOTE.test(a));
  if (areas.length === 0) return placeName(parts[1]);
  const area = areas.map(placeName).reduce((first, second) => t('places.areaPair', { first, second }));
  return t('places.cityArea', { city: placeName(parts[1]), area });
}

/** True when the app has words for this one name (a league scope uses its
 *  own casing for a name it doesn't know). */
export function hasPlaceName(name: string): boolean {
  return i18n.exists(`leagues.cities.${name.trim().toLowerCase().replace(/[\s-]+/g, '_')}`);
}
