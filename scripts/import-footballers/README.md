# Footballers import (S21 dream teams, G2 Career path)

Loads notable footballers from [Wikidata](https://www.wikidata.org/) (CC0) into `public.footballers`, the list players pick from when they build a dream team, and their clubs into `public.footballer_clubs` for the Career path game (G2). Players can only read the table; only this import writes it, through `public.import_footballers` (service_role only). No data, cache or generated SQL goes in this repo.

## Who's in it

Humans whose occupation is association football player ([Q937857](https://www.wikidata.org/wiki/Q937857)) with **at least 30 Wikipedia language editions** (sitelinks). That was about 6,200 players on 28 November 2026 (decided by Dimitris). Use `--min-sitelinks` only for a local experiment.

| Column | From Wikidata |
| :-- | :-- |
| `name` | English label, else the first label there is |
| `aliases` | English aliases, plus the labels in es, pt, it, fr, de, el, tr and nl that differ (10 at most) |
| `position` | The first preferred **position played** (P413) that maps to GK, DEF, MID or FWD, else the first normal one. The map is `POSITION_ITEMS` in `footballer-import.ts`. A player with no mappable position is skipped and reported with the position items he has (or "no position on Wikidata"). |
| `nationality_*` | **Country for sport** (P1532), else **citizenship** (P27) |
| `birth_year` | **Date of birth** (P569) |
| `active_from`, `active_to` | Earliest start and latest end of **member of sports team** (P54). `active_to` is empty (still playing) only for an open stint after the last end, by a player born at most 42 years ago. |
| `fame` | Sitelinks; sorts search and picks auto-fill players |
| `shirt_colours` | The country flag's colours (P163 → P462 → P465), 3 at most |

### Clubs (G2, decided by Dimitris on 28 November 2026)

`public.footballer_clubs` holds each footballer's clubs in career order. The app can't read it; only the Futty Games functions do (it would give the answer away).

- Every **member of sports team** (P54) spell with a start year (P580) is used, ordered by start year and then end year (P582). A spell with no start year can't be placed, so it is dropped.
- **Senior first teams only** (`isSeniorClub`). Two checks leave the other teams out:
  - **By kind (P31).** A team is left out when its kind is one of these, or a subclass read from Wikidata on every run (`EXCLUDED_TEAM_ROOTS`):
    - national sports team ([Q1194951](https://www.wikidata.org/wiki/Q1194951)), which also covers youth national teams;
    - reserve team (Q2412834);
    - farm team (Q31532);
    - U-19 team (Q127433401, Q131453774);
    - association football academy (Q134468886).
  - **By name.** Many reserve and youth sides are filed only as "association football club", so the name is checked too. A team is left out when its name:
    - contains Youth, Academy, Reserves, Primavera, Junior Team, Amateure or an age group (U-23, U21, Under-23s, Sub-20);
    - ends in B, C, II, III or 2 (FC Barcelona C, SK Rapid Wien II, FC Zenit-2);
    - starts with "Jong";
    - ends in Castilla, or is "<club> Juvenil";
    - is a selection side ending in XI.

    "Juniors" and "Junior" don't count: Boca Juniors and Junior de Barranquilla are first teams. Senior clubs that only look like reserve sides go in `SENIOR_CLUB_EXCEPTIONS` (Willem II, SC Ostbahn XI).
- Loans are kept.
- Back-to-back spells at the same club are merged.
- The club name is the English label, else the first label there is.
- A footballer becomes a Career path answer only with at least 3 clubs.
- Each run replaces a footballer's clubs (`public.import_footballer_clubs`, service_role only).

Never read: photos, club crests, or anything else.

## Run it

Needs Node 22.18 or later (it runs the `.ts` file directly). Locally, with the stack running (`npx supabase start`):

```
SUPABASE_SERVICE_ROLE_KEY=<local service_role key> node scripts/import-footballers/run.mjs
```

`npx supabase status` shows the local key. The script:

- lists the players with SPARQL, then reads them 50 at a time from the Wikidata API, retrying Wikidata's 502s and timeouts;
- caches every response in the system temp folder (`--cache <dir>` to change it), so a second run is quick (`--refresh` fetches again);
- writes `footballers-import.sql` next to the cache (`--out` to change it), and `footballers-import-clubs.sql` beside it (load it after the footballers);
- with `SUPABASE_SERVICE_ROLE_KEY`, imports at `SUPABASE_URL`, which defaults to the local stack. It refuses any URL that isn't local unless you pass `--allow-remote` (only Panos imports into production). The key is never printed;
- without the key, only writes the SQL. Load it with `docker cp` and `psql`, as in `scripts/import-venues/README.md`;
- prints the count per position, the clubs and how many players have 3 or more, and every player or team it skipped;
- ends with **Unmapped positions**: each position item no skipped player could be mapped by, with how many players it would bring back and its Wikidata link. Add the ones that are football positions to `POSITION_ITEMS` (with a test), then run again. To get only this list, run it without the key: it reads the cache and writes nothing.

Running it again gives the same data: rows are keyed on the Wikidata id. It never deletes a footballer, so no dream team loses a player.

Tests: `npx jest scripts/import-footballers` (the mapping), `supabase/tests/match-s21-dream-teams.test.sql` (`import_footballers` and everything that reads the table) and `supabase/tests/match-g2-career-path.test.sql` (`import_footballer_clubs` and Career path).
