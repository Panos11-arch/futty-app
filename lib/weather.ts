// P11 Weather in the app (docs/specs/13-payments-bookings.md "Weather,
// condition warnings and blocking pitches"; 05 Product section 14).
//
// The forecast comes from Apple WeatherKit through the venue-weather Edge
// Function, which also checks it against the thresholds in public.app_rules.
// The app keeps no threshold of its own: it shows the banner when the server
// says a threshold was met. A forecast is only ever shown with Apple's
// "Weather" mark and its data-sources link (Apple's attribution rules), so a
// forecast that comes back without them is treated as no forecast.
import { currentLanguage, t } from '@/lib/i18n';
import en from '@/lib/i18n/en.json';
import { formatDecimal } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';
import { dayTitle } from '@/lib/venue-today';

/** The English line, as it always was (lib/weather.test.ts). Screens show
 *  outOfRangeText(), in the app's language (N4b-6a). */
export const OUT_OF_RANGE_TEXT = en.venueToday.weather.outOfRange;

/** "Forecast available closer to the date", in the app's language. */
export function outOfRangeText(): string {
  return t('venueToday.weather.outOfRange');
}

export type Warning = 'rain_chance' | 'heavy_rain' | 'wind' | 'thunderstorm' | 'heat';

/** The worst of the game's hours, as the server worked it out. */
export type Forecast = {
  rain_chance_pct: number;
  rain_mm: number;
  wind_kmh: number;
  temp_min_c: number;
  temp_max_c: number;
  thunderstorm: boolean;
  heavy_rain: boolean;
  /** The app_rules thresholds this forecast meets. */
  warnings: Warning[];
  /** S17: Apple's condition code for the game's first hour ('Clear',
   *  'MostlyCloudy'). Missing from a venue-weather deployed before S17. */
  condition?: string;
};

export type WeatherAttribution = {
  serviceName: string;
  logoLight: string;
  logoDark: string;
  legalPageUrl: string;
};

/** A game in Cyprus time. */
export type GameWindow = { day: string; start: string; end: string };

export type WindowWeather =
  & GameWindow
  & ({ status: 'forecast'; forecast: Forecast } | { status: 'out_of_range' | 'past' | 'unavailable' });

export type GameWeather = { attribution: WeatherAttribution | null; window: WindowWeather };

export type WeatherNudge = GameWindow & { booking_id: string; pitch_ids: string[]; forecast: Forecast };
export type WeatherNudges = { attribution: WeatherAttribution | null; slots: WeatherNudge[] };

const hhmm = (time: string) => time.slice(0, 5);

/** The forecast for one game's hours at a venue. Any failure reads as no forecast. */
export async function fetchGameWeather(venueId: string, game: GameWindow): Promise<GameWeather> {
  const window = { day: game.day, start: hhmm(game.start), end: hhmm(game.end) };
  const none: GameWeather = { attribution: null, window: { ...window, status: 'unavailable' } };
  try {
    const { data, error } = await supabase.functions.invoke('venue-weather', {
      body: { venue_id: venueId, windows: [window] },
    });
    const answer = data?.windows?.[0];
    if (error || !answer) return none;
    // Apple's rules: no forecast without its mark and data-sources link.
    if (!data.attribution && answer.status === 'forecast') return none;
    return { attribution: data.attribution ?? null, window: { ...window, ...answer } };
  } catch {
    return none;
  }
}

/** The Today screen's nudge: booked games, far enough ahead, with a bad forecast. */
export async function fetchWeatherNudges(venueId: string): Promise<WeatherNudges> {
  const none: WeatherNudges = { attribution: null, slots: [] };
  try {
    const { data, error } = await supabase.functions.invoke('venue-weather', {
      body: { venue_id: venueId, nudges: true },
    });
    if (error || !data?.attribution || !Array.isArray(data.slots)) return none;
    return { attribution: data.attribution, slots: data.slots };
  } catch {
    return none;
  }
}

// The banner names what was met, in this order, then the warning. A rain
// chance and heavy rain both read as heavy rain, named once.
const BANNER_REASONS: { reason: string; warnings: Warning[] }[] = [
  { reason: 'venueToday.weather.heavyRain', warnings: ['rain_chance', 'heavy_rain'] },
  { reason: 'venueToday.weather.strongWind', warnings: ['wind'] },
  { reason: 'venueToday.weather.thunderstormsForecast', warnings: ['thunderstorm'] },
  { reason: 'venueToday.weather.heat', warnings: ['heat'] },
];

/** The banner, e.g. "Strong wind forecast. The venue may cancel this booking."; null when no threshold is met. */
export function bannerText(forecast: Forecast): string | null {
  const reasons = BANNER_REASONS.filter((r) => r.warnings.some((w) => forecast.warnings.includes(w))).map((r) => t(r.reason));
  // Whole sentences, one after another.
  return reasons.length ? [...reasons, t('venueToday.weather.mayCancel')].join(' ') : null;
}

/** "Rain 40% · 2.4 mm", or "Rain 40%" with none: millimetres with the app's
 *  decimal mark ("2,4" in Greek), as many decimals as the server sent. */
function rainLine(f: Forecast): string {
  if (f.rain_mm <= 0) return t('venueToday.weather.rain', { chance: f.rain_chance_pct });
  const decimals = String(f.rain_mm).split('.')[1]?.length ?? 0;
  return t('venueToday.weather.rainMm', { chance: f.rain_chance_pct, mm: formatDecimal(f.rain_mm, decimals) });
}

const windLine = (f: Forecast) => t('venueToday.weather.wind', { kmh: f.wind_kmh });

/** The strip's lines: rain, wind, temperature, and thunderstorms when forecast. */
export function forecastLines(f: Forecast): string[] {
  const temperature =
    f.temp_min_c === f.temp_max_c
      ? t('venueToday.weather.celsius', { temp: f.temp_max_c })
      : t('venueToday.weather.celsiusRange', { min: f.temp_min_c, max: f.temp_max_c });
  return [rainLine(f), windLine(f), temperature, ...(f.thunderstorm ? [t('venueToday.weather.thunderstorms')] : [])];
}

/** What made the forecast bad, for the venue's nudge. */
export function warningWords(f: Forecast): string {
  const words: Record<Warning, string> = {
    rain_chance: t('venueToday.weather.warnings.rainChance', { chance: f.rain_chance_pct }),
    heavy_rain: t('venueToday.weather.warnings.heavyRain'),
    wind: t('venueToday.weather.warnings.wind', { kmh: f.wind_kmh }),
    thunderstorm: t('venueToday.weather.warnings.thunderstorms'),
    heat: t('venueToday.weather.celsius', { temp: f.temp_max_c }),
  };
  // A list of what was met; the first word takes a capital in either language.
  const text = f.warnings.map((w) => words[w]).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---- S17: the weather card ("22° · Clear at 20:00", image 03) ---------------

/** Apple's condition code in words: 'MostlyClear' → 'Mostly clear' ("Σχεδόν
 *  καθαρός ουρανός" in Greek, N4b-6a). A code the words files don't know
 *  reads as before in English, and is left out in Greek (my call). */
export function conditionWords(code: string | undefined): string | null {
  if (!code || !/^[A-Za-z]+$/.test(code)) return null;
  const key = `venueToday.weather.conditions.${code}`;
  const known = t(key, { defaultValue: '' });
  if (known) return known;
  if (currentLanguage() !== 'en') return null;
  const words = code.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The card's first line: "22° · Clear at 20:00"; a range over a longer game. */
export function headline(f: Forecast, start: string): string {
  const temperature = f.temp_min_c === f.temp_max_c ? `${f.temp_max_c}°` : `${f.temp_min_c}–${f.temp_max_c}°`;
  const condition = conditionWords(f.condition);
  return condition
    ? t('venueToday.weather.headlineCondition', { temperature, condition, time: hhmm(start) })
    : t('venueToday.weather.headline', { temperature, time: hhmm(start) });
}

/** The card's second line: rain, wind, and thunderstorms when forecast (spec 13). */
export function detailLine(f: Forecast): string {
  return [rainLine(f), windLine(f), ...(f.thunderstorm ? [t('venueToday.weather.thunderstorms')] : [])].join(' · ');
}

const cyprusClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Nicosia',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
});

/** The hour it is now in Cyprus, as a game window: the venue Home tab's "today". */
export function nowWindow(now: Date): GameWindow {
  const p: Record<string, string> = {};
  for (const part of cyprusClock.formatToParts(now)) p[part.type] = part.value;
  const hour = Number(p.hour);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { day: `${p.year}-${p.month}-${p.day}`, start: `${pad(hour)}:00`, end: `${pad((hour + 1) % 24)}:00` };
}

export function nudgeTitle(slot: GameWindow, today: string): string {
  return `${dayTitle(slot.day, today)} ${hhmm(slot.start)}–${hhmm(slot.end)}`;
}
