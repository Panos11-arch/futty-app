#!/usr/bin/env node
// S21: the footballers import. Fetches notable footballers from Wikidata
// (CC0), writes the SQL that loads them, and with SUPABASE_SERVICE_ROLE_KEY
// loads them through public.import_footballers, then their clubs (G2 Career
// path) through public.import_footballer_clubs, and the clubs' badges (short
// name and colours, Futty Games v2) through public.import_clubs. See
// README.md. Needs Node
// 22.18 or later (it runs footballer-import.ts directly).
//
//   node scripts/import-footballers/run.mjs [--min-sitelinks 30] [--cache <dir>]
//        [--out <import.sql>] [--refresh] [--allow-remote]
//
// The cache and the SQL go outside the repo (the system temp folder by
// default). SUPABASE_URL defaults to the local stack; any other URL is
// refused unless --allow-remote is given. The key is never printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import {
  ALIAS_LANGUAGES,
  batches,
  buildClubInfo,
  buildClubs,
  buildCountries,
  clubColourIds,
  clubInfoToSql,
  buildFootballers,
  clubsToSql,
  colourIds,
  countryIds,
  flagId,
  listQuery,
  MIN_SITELINKS,
  excludedTeamClassesQuery,
  parseIds,
  parseList,
  retryAfterMs,
  seniorTeamCheck,
  teamIds,
  toSql,
  withRetry,
} from './footballer-import.ts';
import { isLocalUrl } from '../import-venues/venue-import.ts';

const { values: args } = parseArgs({
  options: {
    'min-sitelinks': { type: 'string', default: String(MIN_SITELINKS) },
    cache: { type: 'string' },
    out: { type: 'string' },
    refresh: { type: 'boolean', default: false },
    'allow-remote': { type: 'boolean', default: false },
  },
});

const minSitelinks = Number(args['min-sitelinks']);
const cacheDir = path.resolve(args.cache ?? path.join(os.tmpdir(), 'futty-footballers'));
const out = path.resolve(args.out ?? path.join(cacheDir, 'footballers-import.sql'));
const clubsOut = out.replace(/[.]sql$/, '') + '-clubs.sql';
const badgesOut = out.replace(/[.]sql$/, '') + '-badges.sql';
mkdirSync(cacheDir, { recursive: true });

// Check where it would write before spending minutes on Wikidata.
const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (key && !isLocalUrl(url) && !args['allow-remote']) {
  console.error(`Refusing to import into ${url}: not local. Pass --allow-remote to use it.`);
  process.exit(2);
}

// A generic client name: no personal details go to Wikidata.
const HEADERS = { 'User-Agent': 'futty-footballer-import/1.0 (CC0 Wikidata import)', Accept: 'application/json' };

// One request at a time, at most one a second: Wikidata answers 429 otherwise.
const PACE_MS = 1000;
let lastRequest = 0;

async function getJson(href) {
  return withRetry(async () => {
    const gap = lastRequest + PACE_MS - Date.now();
    if (gap > 0) await new Promise((r) => setTimeout(r, gap));
    lastRequest = Date.now();
    const res = await fetch(href, { headers: HEADERS, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) {
      throw Object.assign(new Error(`${res.status} ${res.statusText} for ${new URL(href).pathname}`), {
        retryAfterMs: retryAfterMs(res.headers.get('retry-after')),
      });
    }
    return res.json();
  });
}

async function cached(name, make) {
  const file = path.join(cacheDir, name);
  if (!args.refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const value = await make();
  writeFileSync(file, JSON.stringify(value));
  return value;
}

// Only the statements the import reads, so the cache stays small.
// Futty Games v2: P297 (a country's ISO code), P1813 (a club's short name),
// P6364 (a club's colours). A cache from before them needs --refresh.
const KEEP = ['P31', 'P106', 'P413', 'P569', 'P27', 'P1532', 'P54', 'P163', 'P462', 'P465', 'P297', 'P1813', 'P6364'];
function slim(entity) {
  const claims = {};
  for (const p of KEEP) if (entity.claims?.[p]) claims[p] = entity.claims[p];
  return { id: entity.id, missing: entity.missing, labels: entity.labels, aliases: entity.aliases, claims };
}

async function entities(ids, name, languages) {
  const all = {};
  const groups = batches(ids);
  for (const [i, group] of groups.entries()) {
    const part = await cached(`${name}-${i}.json`, async () => {
      const href =
        'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&maxlag=5' +
        `&props=labels|aliases|claims&languages=${languages.join('|')}&ids=${group.join('|')}`;
      const json = await getJson(href);
      if (json.error) throw new Error(`Wikidata: ${json.error.code}`);
      return Object.fromEntries(Object.entries(json.entities ?? {}).map(([id, e]) => [id, slim(e)]));
    });
    Object.assign(all, part);
    if ((i + 1) % 10 === 0 || i + 1 === groups.length) console.log(`  ${name}: ${i + 1}/${groups.length} batch(es)`);
  }
  return all;
}

console.log(`Listing footballers with at least ${minSitelinks} sitelinks...`);
const list = parseList(
  await cached(`list-${minSitelinks}.json`, () =>
    getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(listQuery(minSitelinks))}`),
  ),
);
console.log(`${list.length} footballer(s) listed.`);

const players = await entities(list.map((p) => p.id), `players-${minSitelinks}`, [...ALIAS_LANGUAGES]);
const countries = await entities(countryIds(players), 'countries', ['en']);
const flags = await entities(
  [...new Set(Object.values(countries).map(flagId).filter(Boolean))].sort(),
  'flags',
  ['en'],
);
const colours = await entities([...new Set(Object.values(flags).flatMap(colourIds))].sort(), 'colours', ['en']);

// G2: the clubs, senior first teams only (no national, reserve, youth or academy sides).
// Read before the footballers (Android bug hunt, 12 December 2026): a career
// starts at a senior first team (years active).
const excludedClasses = parseIds(
  await cached('excluded-team-classes.json', () =>
    getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(excludedTeamClassesQuery())}`),
  ),
);
// A new cache name: the old 'teams' batches held only the imported players' teams.
const teams = await entities(teamIds(players), 'teams-all', [...ALIAS_LANGUAGES]);

const thisYear = new Date().getFullYear();
const built = buildFootballers(list, players, buildCountries(countries, flags, colours), thisYear, seniorTeamCheck(teams, excludedClasses));
writeFileSync(out, toSql(built.rows, new Date().toISOString()));

const clubs = buildClubs(built.rows.map((r) => r.id), players, teams, excludedClasses, thisYear);
writeFileSync(clubsOut, clubsToSql(clubs.rows, new Date().toISOString()));
const withThree = clubs.rows.filter((r) => r.clubs.length >= 3).length;

// Futty Games v2: each club's badge (short name, up to two colours).
const usedClubIds = [...new Set(clubs.rows.flatMap((r) => r.clubs.map((c) => c.clubId)))].sort();
const usedTeams = Object.fromEntries(usedClubIds.filter((id) => teams[id]).map((id) => [id, teams[id]]));
const clubColours = await entities(clubColourIds(usedTeams), 'club-colours', ['en']);
const badges = buildClubInfo(usedClubIds, teams, clubColours);
writeFileSync(badgesOut, clubInfoToSql(badges.rows, new Date().toISOString()));
console.log(
  `Clubs: ${clubs.rows.reduce((n, r) => n + r.clubs.length, 0)} for ${clubs.rows.length} footballer(s); ` +
    `${withThree} with 3 or more (Career path's pool). SQL written to ${clubsOut}.`,
);

const byPosition = built.rows.reduce((n, r) => ({ ...n, [r.position]: (n[r.position] ?? 0) + 1 }), {});
console.log(
  `${built.rows.length} footballer(s): ${['GK', 'DEF', 'MID', 'FWD'].map((p) => `${byPosition[p] ?? 0} ${p}`).join(', ')}. ` +
    `${built.rows.filter((r) => r.shirtColours.length === 0).length} without shirt colours. SQL written to ${out}.`,
);
// Futty Games v2: flags and badges.
const noCode = built.rows.filter((r) => r.countryCode === null);
const noCodeCountries = [...new Set(noCode.map((r) => r.nationalityName ?? 'no nationality'))].sort();
console.log(
  `Flags: ${built.rows.length - noCode.length} footballer(s) with a country code, ${noCode.length} without` +
    (noCodeCountries.length ? ` (${noCodeCountries.join(', ')})` : '') + '.',
);
console.log(
  `Badges: ${badges.rows.length} club(s): ${badges.fromWikidata} short name(s) from Wikidata, ` +
    `${badges.shortened} from the name; ${badges.withColours} with colours. SQL written to ${badgesOut}.`,
);

if (key) {
  const { createClient } = await import('@supabase/supabase-js');
  const db = createClient(url, key, { auth: { persistSession: false } });
  let done = 0;
  for (const chunk of batches(built.rows, 500)) {
    const { data, error } = await db.rpc('import_footballers', { p_rows: chunk });
    if (error) {
      console.error(`Import stopped after ${done} footballer(s): ${error.message}`);
      process.exit(1);
    }
    done += data;
  }
  console.log(`Imported ${done} footballer(s) into ${isLocalUrl(url) ? 'the local database' : url}.`);
  let clubCount = 0;
  for (const chunk of batches(clubs.rows, 500)) {
    const { data, error } = await db.rpc('import_footballer_clubs', { p_rows: chunk });
    if (error) {
      console.error(`Club import stopped after ${clubCount} club(s): ${error.message}`);
      process.exit(1);
    }
    clubCount += data;
  }
  console.log(`Imported ${clubCount} club spell(s).`);
  let badgeCount = 0;
  for (const chunk of batches(badges.rows, 500)) {
    const { data, error } = await db.rpc('import_clubs', { p_rows: chunk });
    if (error) {
      console.error(`Badge import stopped after ${badgeCount} club(s): ${error.message}`);
      process.exit(1);
    }
    badgeCount += data;
  }
  console.log(`Imported ${badgeCount} club badge(s).`);
} else {
  console.log('Not imported (no SUPABASE_SERVICE_ROLE_KEY). Run the three SQL files (footballers, clubs, badges, in that order) against the local database, or set the key.');
}

if (built.report.length > 0) {
  console.log(`\nSkipped (${built.report.length}):`);
  for (const line of built.report) console.log(`  - ${line}`);
}
if (built.unmappedPositions.length > 0) {
  // What to add to POSITION_ITEMS in footballer-import.ts next.
  console.log(`\nUnmapped positions (${built.unmappedPositions.length}), players each would bring back:`);
  for (const { id, players } of built.unmappedPositions) {
    console.log(`  - ${id}: ${players} player(s), https://www.wikidata.org/wiki/${id}`);
  }
}
if (clubs.report.length > 0) {
  console.log(`\nClubs skipped (${clubs.report.length}):`);
  for (const line of clubs.report) console.log(`  - ${line}`);
}
if (badges.report.length > 0) {
  console.log(`\nBadges skipped (${badges.report.length}):`);
  for (const line of badges.report) console.log(`  - ${line}`);
}
