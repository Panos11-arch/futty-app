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
//   - main position (Android bug hunt, Anghelo, 12 December 2026): the
//     group (GK, DEF, MID or FWD) his P413 statements name most often; a
//     tie goes to the more attacking group (Cristiano Ronaldo: wing half
//     and forward is FWD). Deprecated statements are ignored. Then the
//     reviewed POSITION_OVERRIDES. A player with no position that maps is
//     skipped and reported,
//     with the position items he has; the run ends with every unmapped item
//     and how many players it would bring back;
//   - nationality: P1532 (country for sport), else P27 (citizenship),
//     preferred first;
//   - years active: the earliest P580 start and the latest P582 end of the
//     P54 (member of sports team) statements. The start counts senior first
//     teams only (isSeniorClub, as the Career clubs) and no youth spell
//     (P2094 competition class = youth football, Q599867): Android bug
//     hunt, 12 December 2026, Thiago Silva started in 2002, not 1998, and
//     Cristiano Ronaldo in 2002, not 1995. No end year (still playing)
//     only when a stint has a start but no end, starts at or after the
//     latest end, and the player was born no more than 42 years ago. Years
//     before 1850, before the player was 10 or after next year are ignored;
//   - shirt colours: the colours of the country's flag (P163 flag, P462
//     colour, P465 hex), up to three, in Wikidata's order;
//   - the flag's code (Futty Games v2, decided by Panos, 30 November 2026):
//     the country's ISO 3166-1 alpha-2 code (P297), or for England,
//     Scotland, Wales, Northern Ireland, the countries that no longer
//     exist, the Netherlands (Q55) and the Kingdom of Denmark, the code
//     lib/flags reads (HOME_NATION_CODES);
//   - clubs' badges (the same decision): a short name (P1813, else a short
//     form of the name: "Real Madrid", never "Real Madrid Club de Fútbol")
//     and up to two colours (P6364, else none);
//   - no photos, no club crests: neither is ever read.

export const MIN_SITELINKS = 30;
/** Born more than this many years ago: a missing end year means retired. */
export const MAX_ACTIVE_AGE = 42;
export const ALIAS_LANGUAGES = ['en', 'es', 'pt', 'it', 'fr', 'de', 'el', 'tr', 'nl'] as const;
export const MAX_ALIASES = 10;
export const MAX_COLOURS = 3;
/** A club badge's colours. */
export const MAX_CLUB_COLOURS = 2;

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
  Q65658786: 'DEF', // left-back (29 November run: Zinchenko)
  Q124355618: 'DEF', // right-back
  Q124650007: 'DEF', // left back
  Q193592: 'MID', // midfielder
  Q1109563: 'MID', // centre half (29 November run: Pedri)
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
  Q114044295: 'FWD', // forward (29 November run: Ghiggia)
  Q1642283: 'FWD', // second striker
  Q6037916: 'FWD', // inside forward
  Q9731197: 'FWD', // centre-forward
  Q11681748: 'FWD', // winger
  Q21707087: 'FWD', // inverted winger
  Q110125430: 'FWD', // false 9
  Q114358150: 'FWD', // right winger
  Q114358158: 'FWD', // left winger
};

/** Reviewed by Anghelo, 12 December 2026 (Android bug hunt, bug 19): players
 *  the majority rule above gets wrong, with why. */
export const POSITION_OVERRIDES: Record<string, { position: Position; reason: string }> = {
  Q694014: { position: 'DEF', reason: 'Shkodran Mustafi: a centre-back' },
  Q168740: { position: 'MID', reason: 'Juan Mata: an attacking midfielder' },
  Q99760796: { position: 'MID', reason: 'Cole Palmer: an attacking midfielder' },
  Q27310755: { position: 'MID', reason: 'Kai Havertz: an attacking midfielder' },
  Q368441: { position: 'MID', reason: 'James Rodríguez: an attacking midfielder' },
  Q202054: { position: 'MID', reason: 'Keisuke Honda: an attacking midfielder' },
  Q313761: { position: 'GK', reason: 'Jorge Campos: a goalkeeper, who played up front only early on' },
};

/** Groups from the most attacking: a tie goes to the first. */
const ATTACKING_FIRST: Position[] = ['FWD', 'MID', 'DEF', 'GK'];

/** P2094 (competition class) youth football: a youth spell at a club. */
export const YOUTH_FOOTBALL = 'Q599867';

// ---- Wikidata JSON (only what's read) ------------------------------------------

type Rank = 'preferred' | 'normal' | 'deprecated';
type DataValue =
  | { type: 'wikibase-entityid'; value: { id: string } }
  | { type: 'time'; value: { time: string } }
  | { type: 'string'; value: string }
  | { type: 'monolingualtext'; value: { text: string; language: string } };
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
  /** The flag's code for lib/flags: "ES", "GB-ENG", "FRG". */
  countryCode: string | null;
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

/** The usable position items a skipped player has, without repeats, in
 *  Wikidata's order (preferred first): the ones POSITION_ITEMS doesn't know. */
export function positionItems(claims: Entity['claims']): string[] {
  return [...new Set(ranked(claims?.P413).map((s) => itemId(s.mainsnak)).filter((id): id is string => !!id))];
}

/** The group his positions name most often; a tie goes to the more attacking. */
export function mainPosition(claims: Entity['claims']): Position | null {
  const votes = new Map<Position, number>();
  for (const s of ranked(claims?.P413)) {
    const position = POSITION_ITEMS[itemId(s.mainsnak) ?? ''];
    if (position) votes.set(position, (votes.get(position) ?? 0) + 1);
  }
  let best: Position | null = null;
  for (const position of ATTACKING_FIRST) {
    if ((votes.get(position) ?? 0) > (best ? votes.get(best)! : 0)) best = position;
  }
  return best;
}

/** A spell in a youth side (P2094 youth football): not his career. */
function isYouthSpell(s: Statement): boolean {
  return (s.qualifiers?.P2094 ?? []).some((q) => itemId(q) === YOUTH_FOOTBALL);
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

/** A year before 1850, before the player was 10, or after next year is a
 *  data error (Wikidata has stints starting in year 1): null. */
function plausibleYear(born: number | null, thisYear: number) {
  const earliest = Math.max(1850, born === null ? 0 : born + 10);
  return (year: number | null) => (year !== null && year >= earliest && year <= thisYear + 1 ? year : null);
}

/** Whether a team (by id) is a senior first team; without one, every team is. */
export type SeniorTeam = (teamId: string) => boolean;

export function yearsActive(
  claims: Entity['claims'],
  born: number | null,
  thisYear: number,
  seniorTeam: SeniorTeam = () => true,
): { activeFrom: number | null; activeTo: number | null } {
  const plausible = plausibleYear(born, thisYear);
  const stints = ranked(claims?.P54).map((s) => ({
    start: plausible(timeYear(s.qualifiers?.P580?.[0])),
    end: plausible(timeYear(s.qualifiers?.P582?.[0])),
    // Android bug hunt, 12 December 2026: a career starts at a senior first team, never in a youth spell.
    senior: !isYouthSpell(s) && seniorTeam(itemId(s.mainsnak) ?? ''),
  }));
  const seniorStarts = stints.filter((s) => s.senior).map((s) => s.start).filter((y): y is number => y !== null);
  const starts = stints.map((s) => s.start).filter((y): y is number => y !== null);
  const ends = stints.map((s) => s.end).filter((y): y is number => y !== null);
  // No senior start known: the earliest start, as before.
  const activeFrom = seniorStarts.length ? Math.min(...seniorStarts) : starts.length ? Math.min(...starts) : null;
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

/** Countries P297 doesn't cover, as lib/flags reads them: the home nations,
 *  the countries footballers played for since 1970 that no longer exist,
 *  and the Netherlands (Q55, the country within the Kingdom) and the Kingdom
 *  of Denmark, which get the code the Kingdom of the Netherlands (Q29999)
 *  and Denmark (Q35) have. Checked against Wikidata on 30 November 2026. */
export const HOME_NATION_CODES: Record<string, string> = {
  Q21: 'GB-ENG', // England
  Q22: 'GB-SCT', // Scotland
  Q25: 'GB-WLS', // Wales
  Q26: 'GB-NIR', // Northern Ireland
  Q713750: 'FRG', // West Germany
  Q16957: 'DD', // East Germany
  Q15180: 'SU', // Soviet Union
  Q83286: 'YU', // Socialist Federal Republic of Yugoslavia
  Q191077: 'YU', // Kingdom of Yugoslavia
  Q33946: 'TCH', // Czechoslovakia
  Q55: 'NL', // Netherlands (the country within the Kingdom, no P297)
  Q756617: 'DK', // Kingdom of Denmark (no P297)
};

/** A country's flag code: the small table first, else its ISO alpha-2 code
 *  (P297, preferred first), upper case. Null when there's neither. */
export function countryCode(country: Entity | undefined): string | null {
  if (!country) return null;
  const known = HOME_NATION_CODES[country.id];
  if (known) return known;
  for (const s of ranked(country.claims?.P297)) {
    const v = s.mainsnak.datavalue;
    if (v?.type === 'string' && /^[A-Za-z]{2}$/.test(v.value)) return v.value.toUpperCase();
  }
  return null;
}

export type Countries = Record<string, { name: string | null; code: string | null; colours: string[] }>;

/** Country id → its English name, its flag's code and up to three flag colours. */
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
      code: countryCode({ ...country, id }),
      colours: [...new Set(hex)].slice(0, MAX_COLOURS),
    };
  }
  return out;
}

// ---- Footballers ---------------------------------------------------------------

/** A position item no player could be mapped by, and how many skipped
 *  players have it: what to add to POSITION_ITEMS next. */
export type UnmappedPosition = { id: string; players: number };

export type Built = { rows: FootballerRow[]; report: string[]; unmappedPositions: UnmappedPosition[] };

/** One row per usable player; a report line for each one skipped. */
export function buildFootballers(
  list: { id: string; fame: number }[],
  entities: Record<string, Entity>,
  countries: Countries,
  thisYear: number,
  seniorTeam?: SeniorTeam,
): Built {
  const rows: FootballerRow[] = [];
  const report: string[] = [];
  const unmapped = new Map<string, number>();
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
    const position = POSITION_OVERRIDES[id]?.position ?? mainPosition(entity.claims);
    if (!position) {
      const items = positionItems(entity.claims);
      if (items.length === 0) {
        report.push(`${id} ${name}: no position on Wikidata`);
      } else {
        report.push(`${id} ${name}: no position that maps to GK, DEF, MID or FWD (has ${items.join(', ')})`);
        for (const item of items) unmapped.set(item, (unmapped.get(item) ?? 0) + 1);
      }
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
      countryCode: country?.code ?? null,
      position,
      birthYear: born,
      ...yearsActive(entity.claims, born, thisYear, seniorTeam),
      fame,
      shirtColours: country?.colours ?? [],
    });
  }
  const unmappedPositions = [...unmapped]
    .map(([item, players]) => ({ id: item, players }))
    .sort((a, b) => b.players - a.players || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { rows, report, unmappedPositions };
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

// ---- Clubs (G2 Career path) ----------------------------------------------------
// Decided by Dimitris, 28 November 2026: every P54 (member of sports team)
// spell with a start year, in career order, at senior first teams only
// (isSeniorClub: no national, youth national, reserve, B/C, youth or
// academy sides, and no youth spell at a senior club: P2094 youth football,
// Android bug hunt, 12 December 2026); loans kept (a loan is just another
// spell); back-to-back spells at the same club merged. Club names: the English label, else the
// first label there is.

export type Stint = { clubId: string; from: number; to: number | null };
export type Club = { clubId: string; name: string; from: number | null; to: number | null };
export type ClubsRow = { footballerId: string; clubs: Club[] };

/** Kinds of team that are never a senior first team, with all their
 *  subclasses, read from Wikidata on every run. Checked on 28 November 2026. */
export const EXCLUDED_TEAM_ROOTS = [
  'Q1194951', // national sports team (national football teams, under-21s, Olympic teams...)
  'Q2412834', // reserve team (Jong Ajax, Real Madrid Castilla, FC Barcelona Atlètic)
  'Q31532', // farm team
  'Q127433401', // U-19 association football team
  'Q131453774', // under-19 football team
  'Q134468886', // association football academy (Manchester United Reserves and Academy)
] as const;

export function excludedTeamClassesQuery(): string {
  const roots = EXCLUDED_TEAM_ROOTS.map((r) => `wd:${r}`).join(' ');
  return `SELECT DISTINCT ?c WHERE { VALUES ?root { ${roots} } ?c wdt:P279* ?root . }`;
}

/** Many reserve and youth sides are only "association football club" on
 *  Wikidata, so the name tells: "Youth", "Academy", "Reserves", "Primavera",
 *  "Junior Team", an age group (U-23, U21, Under-23s, Sub-20), "Amateure",
 *  a trailing B, C, II, III or 2 (FC Barcelona C, SK Rapid Wien II, FC
 *  Zenit-2), "Jong ...", "... Castilla", "<club> Juvenil", and selection
 *  sides ("Europe XI"), which aren't clubs at all. Not "Juniors" or
 *  "Junior": Boca Juniors and Junior de Barranquilla are first teams. */
const NON_SENIOR_WORDS =
  /\b(youth|academy|reserves?|primavera|amateure|junior team|under[- ]?\d{2}s?|u[- ]?\d{2}s?|sub[- ]?\d{2})\b/i;
const NON_SENIOR_SUFFIX = /(\s(B|C|II|III|XI)|[-\s]2)$/;
const NON_SENIOR_FORMS = [/^Jong\s/, /\bCastilla$/, /\S+\s+\S+\s+Juvenil$/];

/** Senior first teams whose name looks like a reserve side's. */
export const SENIOR_CLUB_EXCEPTIONS = new Set([
  'Q332664', // Willem II (Tilburg)
  'Q871718', // SC Ostbahn XI (Vienna's 11th district)
]);

/** The item ids in a SPARQL result's ?c column. */
export function parseIds(json: SparqlJson): Set<string> {
  const ids = new Set<string>();
  for (const b of json.results.bindings) {
    const id = b.c?.value.split('/').pop() ?? '';
    if (QID.test(id)) ids.add(id);
  }
  return ids;
}

/** Back-to-back spells at the same club become one. */
function mergeRuns<T extends { clubId: string; to: number | null }>(spells: T[]): T[] {
  const out: T[] = [];
  for (const spell of spells) {
    const last = out[out.length - 1];
    if (last && last.clubId === spell.clubId) {
      last.to = spell.to === null ? null : Math.max(last.to ?? spell.to, spell.to);
    } else {
      out.push({ ...spell });
    }
  }
  return out;
}

/** A player's spells in career order: by start year, then end year (an
 *  open one last), back-to-back spells at the same club merged. A spell
 *  with no (plausible) start year can't be placed and is dropped. */
export function careerStints(claims: Entity['claims'], born: number | null, thisYear: number): Stint[] {
  const plausible = plausibleYear(born, thisYear);
  const stints: Stint[] = [];
  for (const s of ranked(claims?.P54)) {
    // Android bug hunt, 12 December 2026: youth spells aren't his career.
    if (isYouthSpell(s)) continue;
    const clubId = itemId(s.mainsnak);
    const from = plausible(timeYear(s.qualifiers?.P580?.[0]));
    if (!clubId || from === null) continue;
    const to = plausible(timeYear(s.qualifiers?.P582?.[0]));
    // An end before the start is a Wikidata error: as yearsActive does.
    stints.push({ clubId, from, to: to === null ? null : Math.max(to, from) });
  }
  stints.sort((a, b) => a.from - b.from || (a.to ?? Infinity) - (b.to ?? Infinity));
  return mergeRuns(stints);
}

/** Whether a team is a senior first team: not of an excluded kind, and
 *  not named like a reserve, youth or academy side. */
export function isSeniorClub(team: Entity | undefined, name: string, excludedClasses: Set<string>): boolean {
  if (ranked(team?.claims?.P31).some((s) => excludedClasses.has(itemId(s.mainsnak) ?? ''))) return false;
  if (team && SENIOR_CLUB_EXCEPTIONS.has(team.id)) return true;
  return !(NON_SENIOR_WORDS.test(name) || NON_SENIOR_SUFFIX.test(name) || NON_SENIOR_FORMS.some((f) => f.test(name)));
}

/** isSeniorClub by team id, for years active: a team that couldn't be read isn't. */
export function seniorTeamCheck(teams: Record<string, Entity>, excludedClasses: Set<string>): SeniorTeam {
  return (teamId) => {
    const team = teams[teamId];
    if (!team || team.missing !== undefined) return false;
    const name = (team.labels?.en?.value ?? Object.values(team.labels ?? {})[0]?.value ?? '').trim();
    return isSeniorClub(team, name, excludedClasses);
  };
}

/** Every team (P54) the players played for. */
export function teamIds(entities: Record<string, Entity>): string[] {
  const ids = new Set<string>();
  for (const e of Object.values(entities)) {
    for (const s of ranked(e.claims?.P54)) {
      const id = itemId(s.mainsnak);
      if (id) ids.add(id);
    }
  }
  return [...ids].sort();
}

/** Each footballer's clubs, in order (an empty list clears old ones), and a
 *  report line for each team that couldn't be read. */
export function buildClubs(
  footballerIds: string[],
  entities: Record<string, Entity>,
  teams: Record<string, Entity>,
  excludedClasses: Set<string>,
  thisYear: number,
): { rows: ClubsRow[]; report: string[] } {
  const rows: ClubsRow[] = [];
  const report: string[] = [];
  for (const footballerId of footballerIds) {
    const claims = entities[footballerId]?.claims;
    const clubs: Club[] = [];
    for (const stint of careerStints(claims, birthYear(claims), thisYear)) {
      const team = teams[stint.clubId];
      if (!team || team.missing !== undefined) {
        report.push(`${footballerId}: team ${stint.clubId} not found on Wikidata`);
        continue;
      }
      const name = (team.labels?.en?.value ?? Object.values(team.labels ?? {})[0]?.value ?? '').trim();
      if (!isSeniorClub(team, name, excludedClasses)) continue;
      if (!name) {
        report.push(`${footballerId}: team ${stint.clubId} has no name`);
        continue;
      }
      clubs.push({ clubId: stint.clubId, name, from: stint.from, to: stint.to });
    }
    // Merged again: a left-out spell may have sat between two at one club.
    rows.push({ footballerId, clubs: mergeRuns(clubs) });
  }
  return { rows, report };
}

// ---- Club badges (Futty Games v2) ----------------------------------------------

export type ClubInfoRow = { clubId: string; shortName: string; colours: string[] };

/** Words that say "football club" in a name, taken off its start or end. */
const CLUB_PHRASES = ['Club de Fútbol', 'Club de Futbol', 'Fútbol Club', 'Futbol Club', 'Football Club', 'Futebol Clube'];
const CLUB_ABBREVIATIONS = ['F.C.', 'FC', 'C.F.', 'CF', 'A.F.C.', 'AFC', 'S.F.C.', 'SFC', 'S.S.C.', 'SSC', 'S.C.', 'SC', 'A.C.', 'AC', 'A.S.', 'AS', 'C.D.', 'CD', 'E.C.', 'EC'];
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CLUB_WORDS = [...CLUB_PHRASES, ...CLUB_ABBREVIATIONS].map(escapeRegex).join('|');
const CLUB_START = new RegExp(`^(?:${CLUB_WORDS})(?:\\s+(?:do|de|da|del))?\\s+`, 'u');
const CLUB_END = new RegExp(`\\s+(?:${CLUB_WORDS})$`, 'u');

/** A club's name without "FC", "Club de Fútbol" and the like at its start
 *  or end: "Real Madrid", "Barcelona", "Porto". As it is when nothing (or
 *  too little) would be left. */
export function shortClubName(name: string): string {
  const full = name.trim();
  let short = full;
  for (;;) {
    const next = short.replace(CLUB_START, '').replace(CLUB_END, '').trim();
    if (next === short) break;
    short = next;
  }
  return fitShortName(short.length >= 3 ? short : full);
}

/** clubs_short_name allows at most 60 characters: a longer name is cut after
 *  its last whole word within 60 (or at 60 when one word is longer). */
export const MAX_SHORT_NAME = 60;
function fitShortName(name: string): string {
  if (name.length <= MAX_SHORT_NAME) return name;
  const cut = name.slice(0, MAX_SHORT_NAME + 1);
  const space = cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : name.slice(0, MAX_SHORT_NAME)).trim();
}

/** A club's short name on Wikidata (P1813): English first, then any
 *  language, never an all-capitals code ("RMA", "PSG"). */
export function wikidataShortName(team: Entity | undefined): string | null {
  const values = ranked(team?.claims?.P1813)
    .map((s) => s.mainsnak.datavalue)
    .filter((v): v is Extract<DataValue, { type: 'monolingualtext' }> => v?.type === 'monolingualtext')
    .map((v) => ({ text: v.value.text.trim(), language: v.value.language }));
  const ordered = [...values.filter((v) => v.language === 'en'), ...values.filter((v) => v.language !== 'en')];
  const found = ordered.find((v) => v.text.length > 0 && v.text.length <= 60 && /\p{Ll}/u.test(v.text));
  return found?.text ?? null;
}

/** Every colour item (P6364) the clubs have, without repeats. */
export function clubColourIds(teams: Record<string, Entity>): string[] {
  const ids = new Set<string>();
  for (const team of Object.values(teams)) {
    for (const s of ranked(team.claims?.P6364)) {
      const id = itemId(s.mainsnak);
      if (id) ids.add(id);
    }
  }
  return [...ids].sort();
}

/** Each club's badge: its short name and up to two colours. The counts are
 *  the run's report: short names from Wikidata, short forms of the name,
 *  clubs with colours. */
export function buildClubInfo(
  clubIds: string[],
  teams: Record<string, Entity>,
  colours: Record<string, Entity>,
): { rows: ClubInfoRow[]; report: string[]; fromWikidata: number; shortened: number; withColours: number } {
  const rows: ClubInfoRow[] = [];
  const report: string[] = [];
  let fromWikidata = 0;
  let shortened = 0;
  let withColours = 0;
  for (const clubId of clubIds) {
    const team = teams[clubId];
    if (!team || team.missing !== undefined) {
      report.push(`${clubId}: club not found on Wikidata`);
      continue;
    }
    const name = (team.labels?.en?.value ?? Object.values(team.labels ?? {})[0]?.value ?? '').trim();
    const wiki = wikidataShortName(team);
    const shortName = wiki ?? (name ? shortClubName(name) : '');
    if (!shortName) {
      report.push(`${clubId}: club has no name`);
      continue;
    }
    if (wiki) fromWikidata += 1;
    else shortened += 1;
    const ids: string[] = [];
    for (const s of ranked(team.claims?.P6364)) {
      const id = itemId(s.mainsnak);
      if (id && !ids.includes(id)) ids.push(id);
    }
    const hex = [...new Set(ids.map((c) => colourHex(colours[c])).filter((h): h is string => h !== null))].slice(0, MAX_CLUB_COLOURS);
    if (hex.length > 0) withColours += 1;
    rows.push({ clubId, shortName, colours: hex });
  }
  return { rows, report, fromWikidata, shortened, withColours };
}

/** The club badges SQL for the local database, run after the clubs. */
export function clubInfoToSql(rows: ClubInfoRow[], generatedAt: string, chunk = 500): string {
  const parts = [`-- Club badges (Futty Games v2), generated ${generatedAt} from Wikidata (CC0). ${rows.length} club(s).`, 'begin;'];
  for (const part of batches(rows, chunk)) {
    const json = JSON.stringify(part);
    let tag = 'badges';
    while (json.includes(`$${tag}$`)) tag += '_';
    parts.push(`select public.import_clubs($${tag}$${json}$${tag}$::jsonb);`);
  }
  parts.push('commit;', '');
  return parts.join('\n');
}

/** The clubs SQL for the local database, run after the footballers. */
export function clubsToSql(rows: ClubsRow[], generatedAt: string, chunk = 500): string {
  const parts = [`-- Footballer clubs (G2), generated ${generatedAt} from Wikidata (CC0). ${rows.length} footballer(s).`, 'begin;'];
  for (const part of batches(rows, chunk)) {
    const json = JSON.stringify(part);
    let tag = 'clubs';
    while (json.includes(`$${tag}$`)) tag += '_';
    parts.push(`select public.import_footballer_clubs($${tag}$${json}$${tag}$::jsonb);`);
  }
  parts.push('commit;', '');
  return parts.join('\n');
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
