# Footballers import (S21 dream teams, G2 Career path, Futty Games v2)

Loads notable footballers from [Wikidata](https://www.wikidata.org/) (CC0) into `public.footballers`, the list players pick from when they build a dream team, and their clubs into `public.footballer_clubs` for the Career path game (G2). Players can only read the table; only this import writes it, through `public.import_footballers` (service_role only). No data, cache or generated SQL goes in this repo.

## Who's in it

Humans whose occupation is association football player ([Q937857](https://www.wikidata.org/wiki/Q937857)) with **at least 30 Wikipedia language editions** (sitelinks). That was about 6,200 players on 28 November 2026 (decided by Dimitris). Use `--min-sitelinks` only for a local experiment.

| Column | From Wikidata |
| :-- | :-- |
| `name` | English label, else the first label there is |
| `aliases` | English aliases, plus the labels in es, pt, it, fr, de, el, tr and nl that differ (10 at most) |
| `position` | The group (GK, DEF, MID or FWD) his **position played** (P413) statements name most often; a tie goes to the more attacking group (12 December 2026). Then the reviewed `POSITION_OVERRIDES`, each with its reason. The map is `POSITION_ITEMS` in `footballer-import.ts`. A player with no mappable position is skipped and reported with the position items he has (or "no position on Wikidata"). |
| `nationality_*` | **Country for sport** (P1532), else **citizenship** (P27) |
| `birth_year` | **Date of birth** (P569) |
| `active_from`, `active_to` | Earliest start and latest end of **member of sports team** (P54). The start counts senior first teams only, never a youth spell (P2094 youth football, Q599867; 12 December 2026). `active_to` is empty (still playing) only for an open stint after the last end, by a player born at most 42 years ago. |
| `fame` | Sitelinks; sorts search and picks auto-fill players |
| `shirt_colours` | The country flag's colours (P163 → P462 → P465), 3 at most |
| `country_code` | The flag's code for `lib/flags`: the country's **ISO 3166-1 alpha-2 code** (P297). England, Scotland, Wales, Northern Ireland, the countries that no longer exist and two countries Wikidata gives no P297 come from `HOME_NATION_CODES` in `footballer-import.ts` instead: `GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`, West Germany `FRG`, East Germany `DD`, the Soviet Union `SU`, Yugoslavia `YU`, Czechoslovakia `TCH`, the Netherlands (Q55, the country within the Kingdom) `NL` and the Kingdom of Denmark (Q756617) `DK`. A test checks that `lib/flags` draws every one. |

`display_name` isn't imported: the database sets it after every import. It is the name, or "Ronaldo (Brazil)" when another footballer has the same name (accents and case ignored), so the games' questions and answers tell them apart.

The daily games (Guess the player, Career path, Grid, Quiz) only pick footballers whose career started in `app_rules.games_min_career_start` (1970) or later, read from `active_from`. The dream team search has everyone.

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

### Club badges (Futty Games v2, decided by Panos on 30 November 2026)

`public.clubs` holds a badge for each club a footballer played for. The app never reads it directly; the games add it to the Grid's rows and Career path's clubs.

- **Short name**: the club's **short name** (P1813), English first, never an all-capitals code (RMA, PSG). Else a short form of the name (`shortClubName`): "FC", "CF", "AFC", "SSC", "Club de Fútbol", "Football Club", "Futebol Clube do" and the like come off the start or end, so the Grid shows "Real Madrid", never "Real Madrid Club de Fútbol".
- **Colours**: the club's **official colours** (P6364 → P465), 2 at most, else none (the badge then uses a kit colour of its own).
- Each run upserts them (`public.import_clubs`, service_role only).

Never read: photos, club crests, or anything else.

## Run it

Needs Node 22.18 or later (it runs the `.ts` file directly). Locally, with the stack running (`npx supabase start`):

```
SUPABASE_SERVICE_ROLE_KEY=<local service_role key> node scripts/import-footballers/run.mjs
```

`npx supabase status` shows the local key. The script:

- lists the players with SPARQL, then reads them 50 at a time from the Wikidata API, retrying Wikidata's 502s and timeouts;
- caches every response in the system temp folder (`--cache <dir>` to change it), so a second run is quick (`--refresh` fetches again);
- writes `footballers-import.sql` next to the cache (`--out` to change it), and `footballers-import-clubs.sql` and `footballers-import-badges.sql` beside it (load them after the footballers, in that order);
- a cache made before Futty Games v2 lacks the country codes, short names and colours: run once with `--refresh`;
- with `SUPABASE_SERVICE_ROLE_KEY`, imports at `SUPABASE_URL`, which defaults to the local stack. It refuses any URL that isn't local unless you pass `--allow-remote` (only Panos imports into production). The key is never printed;
- without the key, only writes the SQL. Load it with `docker cp` and `psql`, as in `scripts/import-venues/README.md`;
- prints the count per position, the clubs and how many players have 3 or more, and every player or team it skipped;
- prints **Flags** (how many footballers have a country code, and the countries without one) and **Badges** (how many short names came from Wikidata and how many from the name, and how many clubs have colours);
- ends with **Unmapped positions**: each position item no skipped player could be mapped by, with how many players it would bring back and its Wikidata link. Add the ones that are football positions to `POSITION_ITEMS` (with a test), then run again. To get only this list, run it without the key: it reads the cache and writes nothing.

Running it again gives the same data: rows are keyed on the Wikidata id. It never deletes a footballer, so no dream team loses a player.

Tests: `npx jest scripts/import-footballers` (the mapping), `supabase/tests/match-s21-dream-teams.test.sql` (`import_footballers` and everything that reads the table), `supabase/tests/match-g2-career-path.test.sql` (`import_footballer_clubs` and Career path) and `supabase/tests/match-games-v2.test.sql` (country codes, display names, `import_clubs` and the modern pools).
