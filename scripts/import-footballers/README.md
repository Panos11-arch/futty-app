# Footballers import (S21 dream teams)

Loads notable footballers from [Wikidata](https://www.wikidata.org/) (CC0) into `public.footballers`, the list players pick from when they build a dream team. Players can only read the table; only this import writes it, through `public.import_footballers` (service_role only). No data, cache or generated SQL goes in this repo.

## Who's in it

Humans whose occupation is association football player ([Q937857](https://www.wikidata.org/wiki/Q937857)) with **at least 30 Wikipedia language editions** (sitelinks). That was about 6,200 players on 28 November 2026 (decided by Dimitris). Use `--min-sitelinks` only for a local experiment.

| Column | From Wikidata |
| :-- | :-- |
| `name` | English label, else the first label there is |
| `aliases` | English aliases, plus the labels in es, pt, it, fr, de, el, tr and nl that differ (10 at most) |
| `position` | The first preferred **position played** (P413) that maps to GK, DEF, MID or FWD, else the first normal one. The map is `POSITION_ITEMS` in `footballer-import.ts`. A player with no mappable position is skipped and reported. |
| `nationality_*` | **Country for sport** (P1532), else **citizenship** (P27) |
| `birth_year` | **Date of birth** (P569) |
| `active_from`, `active_to` | Earliest start and latest end of **member of sports team** (P54). `active_to` is empty (still playing) only for an open stint after the last end, by a player born at most 42 years ago. |
| `fame` | Sitelinks; sorts search and picks auto-fill players |
| `shirt_colours` | The country flag's colours (P163 → P462 → P465), 3 at most |

Never read: photos, club crests, or anything else.

## Run it

Needs Node 22.18 or later (it runs the `.ts` file directly). Locally, with the stack running (`npx supabase start`):

```
SUPABASE_SERVICE_ROLE_KEY=<local service_role key> node scripts/import-footballers/run.mjs
```

`npx supabase status` shows the local key. The script:

- lists the players with SPARQL, then reads them 50 at a time from the Wikidata API, retrying Wikidata's 502s and timeouts;
- caches every response in the system temp folder (`--cache <dir>` to change it), so a second run is quick (`--refresh` fetches again);
- writes `footballers-import.sql` next to the cache (`--out` to change it);
- with `SUPABASE_SERVICE_ROLE_KEY`, imports at `SUPABASE_URL`, which defaults to the local stack. It refuses any URL that isn't local unless you pass `--allow-remote` (only Panos imports into production). The key is never printed;
- without the key, only writes the SQL. Load it with `docker cp` and `psql`, as in `scripts/import-venues/README.md`;
- prints the count per position and every player it skipped.

Running it again gives the same data: rows are keyed on the Wikidata id. It never deletes a footballer, so no dream team loses a player.

Tests: `npx jest scripts/import-footballers` (the mapping) and `supabase/tests/match-s21-dream-teams.test.sql` (`import_footballers` and everything that reads the table).
