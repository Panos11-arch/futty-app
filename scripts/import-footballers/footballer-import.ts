// S21: the footballers import (decided by Dimitris, 28 November 2026).
// Turns Wikidata (CC0) into rows for public.import_footballers. No file or
// network access here (run.mjs does that), so all of it is tested.
//
// Rules:
//   - notable players only: humans whose occupation is association football
//     player (Q937857) with at least MIN_SITELINKS Wikipedia language
//     editions (30, about 6,200 people on 28 November 2026), who are
//     mainly footballers (isFootballer), so a physicist or a politician who
//     once played isn't a "player";
//   - name: the English label, else Spanish, Portuguese, Italian, French,
//     German, Dutch, Turkish, Greek, else the first label there is. Also-known-as
//     names: the English aliases and the labels in a few other languages,
//     without repeats, so "Valdes" or a local spelling finds the player;
//   - main position: the first preferred P413 statement that maps to GK,
//     DEF, MID or FWD, else the first normal one. Deprecated statements are
//     ignored. A player with no position that maps is skipped and reported;
//   - nationality: P1532 (country for sport), else P27 (citizenship),
//     preferred first;
//   - years active: the earliest P580 start and the latest P582 end of the
//     P54 (member of sports team) statements. No end year (still playing)
//     only when a stint has a start but no end, starts at or after the
//     latest end, and the player was born no more than 42 years ago. Years
//     before 1850, before the player was 10 or after next year are ignored;
//   - shirt colours: the colours of the country's flag (P163 flag, P462
//     colour, P465 hex), up to three, in Wikidata's order;
//   - no photos, no club crests: neither is ever read.

export const MIN_SITELINKS = 30;
/** Born more than this many years ago: a missing end year means retired. */
export const MAX_ACTIVE_AGE = 42;
export const ALIAS_LANGUAGES = ['en', 'es', 'pt', 'it', 'fr', 'de', 'el', 'tr', 'nl'] as const;
export const MAX_ALIASES = 10;
export const MAX_COLOURS = 3;

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';

/** Wikidata position items (instances of Q4611891, association football
 *  position, plus the generic sports items footballers use), checked against
 *  Wikidata on 28 November 2026. Ambiguous ones (centre half, outrunner),
 *  captaincy and other sports' positions (handball, ice hockey) aren't
 *  positions here. */
export const POSITION_ITEMS: Record<string, Position> = {
  Q201330: 'GK', // goalkeeper
  Q172964: 'GK', // goalkeeper (any sport)
  Q3522468: 'DEF', // libero
  Q23806: 'MID', // "10"
  Q1369558: 'FWD', // winger (any sport)
  Q3446915: 'FWD', // attacker
  Q5705105: 'GK', // libero goalkeeper
  Q336286: 'DEF', // defender
  Q268258: 'DEF', // centre-back
  Q904289: 'DEF', // stopper
  Q1489923: 'DEF', // sweeper
  Q1890607: 'DEF', // (defender subclass)
  Q90173132: 'DEF', // full-back
  Q107213256: 'DEF', // wing-back
  Q124355618: 'DEF', // right-back
  Q124650007: 'DEF', // left back
  Q193592: 'MID', // midfielder
  Q340894: 'MID', // number 8
  Q1201458: 'MID', // playmaker
  Q6008848: 'MID', // central midfielder
  Q8025128: 'MID', // wing half
  Q16501245: 'MID', // wide midfielder
  Q18691898: 'MID', // defensive midfielder
  Q90326494: 'MID', // attacking midfielder
  Q114358123: 'MID', // right midfielder
  Q114358125: 'MID', // left midfielder
  Q280658: 'FWD', // forward
  Q1642283: 'FWD', // second striker
  Q6037916: 'FWD', // inside forward
  Q9731197: 'FWD', // centre-forward
  Q11681748: 'FWD', // winger
  Q21707087: 'FWD', // inverted winger
  Q110125430: 'FWD', // false 9
  Q114358150: 'FWD', // right winger
  Q114358158: 'FWD', // left winger
};

// ---- Wikidata JSON (only what's read) ------------------------------------------

type Rank = 'preferred' | 'normal' | 'deprecated';
type DataValue =
  | { type: 'wikibase-entityid'; value: { id: string } }
  | { type: 'time'; value: { time: string } }
  | { type: 'string'; value: string };
type Snak = { snaktype: string; datavalue?: DataValue };
export type Statement = { rank: Rank; mainsnak: Snak; qualifiers?: Record<string, Snak[]> };
export type Entity = {
  id: string;
  missing?: string;
  labels?: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
  claims?: Record<string, Statement[]>;
  sitelinks?: Record<string, unknown>;
};
export type SparqlJson = { results: { bindings: Record<string, { value: string } | undefined>[] } };

export type FootballerRow = {
  id: string;
  name: string;
  aliases: string[];
  nationalityId: string | null;
  nationalityName: string | null;
  position: Position;
  birthYear: number | null;
  activeFrom: number | null;
  activeTo: number | null;
  fame: number;
  shirtColours: string[];
};

// ---- Queries -------------------------------------------------------------------

/** Every notable footballer's id and sitelink count. */
export function listQuery(minSitelinks: number = MIN_SITELINKS): string {
  if (!Number.isInteger(minSitelinks) || minSitelinks < 1) throw new Error('minSitelinks must be a positive whole number');
  return [
    'SELECT ?p ?s WHERE {',
    '  ?p wdt:P106 wd:Q937857; wdt:P31 wd:Q5; wikibase:sitelinks ?s .',
    `  FILTER(?s >= ${minSitelinks})`,
    '}',
  ].join('\n');
}

const QID = /^Q[1-9][0-9]*$/;

/** The SPARQL list as ids and fame, most famous first, without repeats. */
export function parseList(json: SparqlJson): { id: string; fame: number }[] {
  const seen = new Map<string, number>();
  for (const b of json.results.bindings) {
    const id = b.p?.value.split('/').pop() ?? '';
    const fame = Number(b.s?.value);
    if (!QID.test(id) || !Number.isFinite(fame)) continue;
    seen.set(id, Math.max(seen.get(id) ?? 0, fame));
  }
  return [...seen].map(([id, fame]) => ({ id, fame })).sort((a, b) => b.fame - a.fame || a.id.localeCompare(b.id));
}

/** Splits ids into wbgetentities batches (50 is the API's limit). */
export function batches<T>(items: T[], size = 50): T[][] {
  if (size < 1) throw new Error('size must be at least 1');
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---- Reading statements --------------------------------------------------------

/** Usable statements, preferred first, then in Wikidata's order. */
function ranked(statements: Statement[] | undefined): Statement[] {
  const usable = (statements ?? []).filter((s) => s.rank !== 'deprecated' && s.mainsnak.snaktype === 'value');
  return [...usable.filter((s) => s.rank === 'preferred'), ...usable.filter((s) => s.rank !== 'preferred')];
}

function itemId(snak: Snak | undefined): string | null {
  const v = snak?.datavalue;
  return v?.type === 'wikibase-entityid' && QID.test(v.value.id) ? v.value.id : null;
}

/** "+1982-04-14T00:00:00Z" → 1982. Null for BCE or anything unreadable. */
export function yearOf(time: string | undefined): number | null {
  const m = /^\+(\d{4,})-/.exec(time ?? '');
  return m ? Number(m[1]) : null;
}

function timeYear(snak: Snak | undefined): number | null {
  const v = snak?.datavalue;
  return v?.type === 'time' ? yearOf(v.value.time) : null;
}

export function mainPosition(claims: Entity['claims']): Position | null {
  for (const s of ranked(claims?.P413)) {
    const position = POSITION_ITEMS[itemId(s.mainsnak) ?? ''];
    if (position) return position;
  }
  return null;
}

export function nationalityId(claims: Entity['claims']): string | null {
  for (const property of ['P1532', 'P27']) {
    for (const s of ranked(claims?.[property])) {
      const id = itemId(s.mainsnak);
      if (id) return id;
    }
  }
  return null;
}

export function birthYear(claims: Entity['claims']): number | null {
  for (const s of ranked(claims?.P569)) {
    const year = timeYear(s.mainsnak);
    if (year !== null) return year;
  }
  return null;
}

export function yearsActive(
  claims: Entity['claims'],
  born: number | null,
  thisYear: number,
): { activeFrom: number | null; activeTo: number | null } {
  // A year before 1850, before the player was 10, or after next year is a
  // data error (Wikidata has stints starting in year 1): ignore it.
  const earliest = Math.max(1850, born === null ? 0 : born + 10);
  const plausible = (year: number | null) => (year !== null && year >= earliest && year <= thisYear + 1 ? year : null);
  const stints = ranked(claims?.P54).map((s) => ({
    start: plausible(timeYear(s.qualifiers?.P580?.[0])),
    end: plausible(timeYear(s.qualifiers?.P582?.[0])),
  }));
  const starts = stints.map((s) => s.start).filter((y): y is number => y !== null);
  const ends = stints.map((s) => s.end).filter((y): y is number => y !== null);
  const activeFrom = starts.length ? Math.min(...starts) : null;
  const lastEnd = ends.length ? Math.max(...ends) : null;
  const lastStart = starts.length ? Math.max(...starts) : null;
  const openStint = stints.some((s) => s.start !== null && s.end === null && (lastEnd === null || s.start >= lastEnd));
  const youngEnough = born !== null && thisYear - born <= MAX_ACTIVE_AGE;
  let activeTo: number | null;
  if (openStint && youngEnough) activeTo = null;
  else if (lastEnd !== null && lastStart !== null) activeTo = Math.max(lastEnd, lastStart);
  else activeTo = lastEnd ?? lastStart;
  if (activeFrom !== null && activeTo !== null && activeTo < activeFrom) activeTo = activeFrom;
  return { activeFrom, activeTo };
}

/** Lower case, accents off, punctuation as spaces: the same key the
 *  database searches on (public.footballer_search_key). */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Where the name comes from when there's no English label: Latin-script
 *  languages first (Sergio Ramos came out "Σέρχιο Ράμος" otherwise). */
const NAME_LANGUAGES = ['en', 'es', 'pt', 'it', 'fr', 'de', 'nl', 'tr', 'el'] as const;

/** Football as a first occupation: association football player (Q937857),
 *  association football manager (Q628099) or coach (Q41583). */
const FOOTBALL_ROLES = new Set(['Q937857', 'Q628099', 'Q41583']);
/** This many different teams (P54) is a real playing career. */
const CAREER_TEAMS = 3;

/** Whether someone is mainly a footballer: their first usable occupation
 *  (preferred first) is a football one (managers who played, like Pep
 *  Guardiola, count), or they played for at least three teams (real players
 *  whose first occupation is a Wikidata error: Marco van Basten's is "Text
 *  Encoding Initiative"). Leaves out famous people who once played (Niels
 *  Bohr, Viktor Orbán, Sean Connery). Other sports' players (American
 *  football, cycling) fail the position map after this. */
export function isFootballer(claims: Entity['claims']): boolean {
  const first = ranked(claims?.P106).find((s) => itemId(s.mainsnak) !== null);
  if (FOOTBALL_ROLES.has(itemId(first?.mainsnak) ?? '')) return true;
  const teams = new Set(ranked(claims?.P54).map((s) => itemId(s.mainsnak)).filter(Boolean));
  return teams.size >= CAREER_TEAMS;
}

export function names(entity: Entity): { name: string | null; aliases: string[] } {
  const labels = entity.labels ?? {};
  const preferred = NAME_LANGUAGES.map((lang) => labels[lang]?.value).find(Boolean);
  const name = (preferred ?? Object.values(labels)[0]?.value ?? '').trim() || null;
  if (!name) return { name: null, aliases: [] };
  const seen = new Set([searchKey(name)]);
  const aliases: string[] = [];
  const candidates = [
    ...(entity.aliases?.en ?? []).map((a) => a.value),
    ...ALIAS_LANGUAGES.map((lang) => labels[lang]?.value ?? ''),
  ];
  for (const raw of candidates) {
    const alias = raw.trim();
    const key = searchKey(alias);
    if (!key || seen.has(key) || aliases.length >= MAX_ALIASES) continue;
    seen.add(key);
    aliases.push(alias);
  }
  return { name, aliases };
}

// ---- Countries and colours -----------------------------------------------------

/** A country's flag item (P163). */
export function flagId(country: Entity | undefined): string | null {
  for (const s of ranked(country?.claims?.P163)) {
    const id = itemId(s.mainsnak);
    if (id) return id;
  }
  return null;
}

/** A flag's colour items (P462), in order, without repeats. */
export function colourIds(flag: Entity | undefined): string[] {
  const ids: string[] = [];
  for (const s of ranked(flag?.claims?.P462)) {
    const id = itemId(s.mainsnak);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** A colour item's sRGB hex (P465), as "#RRGGBB". */
export function colourHex(colour: Entity | undefined): string | null {
  for (const s of ranked(colour?.claims?.P465)) {
    const v = s.mainsnak.datavalue;
    if (v?.type === 'string' && /^#?[0-9A-Fa-f]{6}$/.test(v.value)) return `#${v.value.replace('#', '').toUpperCase()}`;
  }
  return null;
}

export type Countries = Record<string, { name: string | null; colours: string[] }>;

/** Country id → its English name and up to three flag colours. */
export function buildCountries(
  countries: Record<string, Entity>,
  flags: Record<string, Entity>,
  colours: Record<string, Entity>,
): Countries {
  const out: Countries = {};
  for (const [id, country] of Object.entries(countries)) {
    const flag = flags[flagId(country) ?? ''];
    const hex = colourIds(flag)
      .map((c) => colourHex(colours[c]))
      .filter((h): h is string => h !== null);
    out[id] = {
      name: country.labels?.en?.value ?? Object.values(country.labels ?? {})[0]?.value ?? null,
      colours: [...new Set(hex)].slice(0, MAX_COLOURS),
    };
  }
  return out;
}

// ---- Footballers ---------------------------------------------------------------

export type Built = { rows: FootballerRow[]; report: string[] };

/** One row per usable player; a report line for each one skipped. */
export function buildFootballers(
  list: { id: string; fame: number }[],
  entities: Record<string, Entity>,
  countries: Countries,
  thisYear: number,
): Built {
  const rows: FootballerRow[] = [];
  const report: string[] = [];
  for (const { id, fame } of list) {
    const entity = entities[id];
    if (!entity || entity.missing !== undefined) {
      report.push(`${id}: not found on Wikidata`);
      continue;
    }
    const { name, aliases } = names(entity);
    if (!name) {
      report.push(`${id}: no name`);
      continue;
    }
    if (!isFootballer(entity.claims)) {
      report.push(`${id} ${name}: not mainly a footballer`);
      continue;
    }
    const position = mainPosition(entity.claims);
    if (!position) {
      report.push(`${id} ${name}: no position that maps to GK, DEF, MID or FWD`);
      continue;
    }
    const born = birthYear(entity.claims);
    const nation = nationalityId(entity.claims);
    const country = nation ? countries[nation] : undefined;
    rows.push({
      id,
      name,
      aliases,
      nationalityId: nation,
      nationalityName: country?.name ?? null,
      position,
      birthYear: born,
      ...yearsActive(entity.claims, born, thisYear),
      fame,
      shirtColours: country?.colours ?? [],
    });
  }
  return { rows, report };
}

/** Every country id the rows need. */
export function countryIds(entities: Record<string, Entity>): string[] {
  const ids = new Set<string>();
  for (const e of Object.values(entities)) {
    const id = nationalityId(e.claims);
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

// ---- Output --------------------------------------------------------------------

/** The SQL for the local database: one import_footballers call per chunk,
 *  in one transaction. Dollar quoting with a tag the data can't contain. */
export function toSql(rows: FootballerRow[], generatedAt: string, chunk = 500): string {
  const parts = [
    `-- Footballers import (S21), generated ${generatedAt} from Wikidata (CC0). ${rows.length} footballer(s).`,
    'begin;',
  ];
  for (const part of batches(rows, chunk)) {
    const json = JSON.stringify(part);
    let tag = 'footballers';
    while (json.includes(`$${tag}$`)) tag += '_';
    parts.push(`select public.import_footballers($${tag}$${json}$${tag}$::jsonb);`);
  }
  parts.push('commit;', '');
  return parts.join('\n');
}

/** A Retry-After header in seconds, as milliseconds. */
export function retryAfterMs(header: string | null): number | undefined {
  const seconds = Number(header);
  return header !== null && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** Retries a flaky call (the Wikidata endpoints return 502s, 429s and
 *  timeouts). An error carrying retryAfterMs waits that long. */
export async function withRetry<T>(
  call: () => Promise<T>,
  { tries = 6, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), baseMs = 2000 } = {},
): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      last = error;
      const asked = (error as { retryAfterMs?: number } | null)?.retryAfterMs;
      if (attempt < tries) await wait(asked ?? baseMs * attempt);
    }
  }
  throw last;
}
