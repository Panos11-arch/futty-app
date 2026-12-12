import {
  batches,
  birthYear,
  buildClubs,
  careerStints,
  clubsToSql,
  excludedTeamClassesQuery,
  isSeniorClub,
  SENIOR_CLUB_EXCEPTIONS,
  parseIds,
  teamIds,
  buildCountries,
  buildClubInfo,
  buildFootballers,
  clubColourIds,
  clubInfoToSql,
  countryCode,
  HOME_NATION_CODES,
  shortClubName,
  wikidataShortName,
  colourHex,
  colourIds,
  countryIds,
  type Entity,
  flagId,
  isFootballer,
  listQuery,
  mainPosition,
  POSITION_OVERRIDES,
  seniorTeamCheck,
  MIN_SITELINKS,
  names,
  nationalityId,
  parseList,
  retryAfterMs,
  searchKey,
  type Statement,
  toSql,
  withRetry,
  yearOf,
  yearsActive,
} from './footballer-import';
import { flagSvg } from '@/lib/flags';

const item = (id: string, rank: Statement['rank'] = 'normal', qualifiers?: Statement['qualifiers']): Statement => ({
  rank,
  mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id } } },
  ...(qualifiers ? { qualifiers } : {}),
});
const str = (v: string, rank: Statement['rank'] = 'normal'): Statement => ({
  rank,
  mainsnak: { snaktype: 'value', datavalue: { type: 'string', value: v } },
});
const text = (v: string, language: string, rank: Statement['rank'] = 'normal'): Statement => ({
  rank,
  mainsnak: { snaktype: 'value', datavalue: { type: 'monolingualtext', value: { text: v, language } } },
});
const time = (t: string): Statement => ({ rank: 'normal', mainsnak: { snaktype: 'value', datavalue: { type: 'time', value: { time: t } } } });
const timeSnak = (year: number) => [{ snaktype: 'value', datavalue: { type: 'time' as const, value: { time: `+${year}-01-01T00:00:00Z` } } }];
const stint = (start?: number, end?: number) =>
  item('Q1', 'normal', {
    ...(start ? { P580: timeSnak(start) } : {}),
    ...(end ? { P582: timeSnak(end) } : {}),
  });

const valdes: Entity = {
  id: 'Q9001',
  labels: { en: { value: 'Víctor Valdés' }, es: { value: 'Víctor Valdés' }, el: { value: 'Βίκτορ Βαλδές' } },
  aliases: { en: [{ value: 'Victor Valdes Arribas' }, { value: 'víctor valdés' }] },
  claims: {
    P106: [item('Q937857')],
    P413: [item('Q201330')],
    P569: [time('+1982-01-14T00:00:00Z')],
    P27: [item('Q29')],
    P54: [stint(2002, 2014), stint(2014, 2016), stint(2016, 2017)],
  },
};

describe('the list query', () => {
  it('asks for footballers with at least 30 sitelinks by default', () => {
    expect(MIN_SITELINKS).toBe(30);
    expect(listQuery()).toContain('wd:Q937857');
    expect(listQuery()).toContain('FILTER(?s >= 30)');
    expect(listQuery(20)).toContain('FILTER(?s >= 20)');
  });

  it('refuses a cut-off that is not a positive whole number', () => {
    expect(() => listQuery(0)).toThrow();
    expect(() => listQuery(2.5)).toThrow();
  });

  it('parses ids and fame, most famous first, without repeats or junk', () => {
    const json = {
      results: {
        bindings: [
          { p: { value: 'http://www.wikidata.org/entity/Q2' }, s: { value: '40' } },
          { p: { value: 'http://www.wikidata.org/entity/Q1' }, s: { value: '90' } },
          { p: { value: 'http://www.wikidata.org/entity/Q2' }, s: { value: '41' } },
          { p: { value: 'http://www.wikidata.org/entity/L5' }, s: { value: '99' } },
          { p: { value: 'http://www.wikidata.org/entity/Q3' }, s: { value: 'x' } },
          {},
        ],
      },
    };
    expect(parseList(json)).toEqual([
      { id: 'Q1', fame: 90 },
      { id: 'Q2', fame: 41 },
    ]);
  });

  it('splits into batches of 50', () => {
    const ids = Array.from({ length: 120 }, (_, i) => `Q${i + 1}`);
    expect(batches(ids).map((b) => b.length)).toEqual([50, 50, 20]);
    expect(batches([])).toEqual([]);
    expect(() => batches(ids, 0)).toThrow();
  });
});

describe('reading a footballer', () => {
  it('takes the group named most often, a tie going to the more attacking (bug hunt, 12 December)', () => {
    // Cristiano Ronaldo (Q11571): wing half and forward, one each: a forward.
    expect(mainPosition({ P413: [item('Q8025128'), item('Q280658')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q280658'), item('Q193592', 'preferred')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q268258'), item('Q336286'), item('Q193592')] })).toBe('DEF');
    expect(mainPosition({ P413: [item('Q193592'), item('Q18691898'), item('Q280658')] })).toBe('MID');
    expect(mainPosition({ P413: [item('Q201330'), item('Q268258')] })).toBe('DEF');
    expect(mainPosition({ P413: [item('Q201330'), item('Q201330', 'preferred'), item('Q268258')] })).toBe('GK');
    expect(mainPosition({ P413: [item('Q201330', 'deprecated'), item('Q268258')] })).toBe('DEF');
    expect(mainPosition({ P413: [item('Q715772'), item('Q11681748')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q715772')] })).toBeNull();
    // Kevin De Bruyne (Q357984) is a "10" (Q23806) on Wikidata; generic items count too.
    expect(mainPosition({ P413: [item('Q23806')] })).toBe('MID');
    expect(mainPosition({ P413: [item('Q172964')] })).toBe('GK');
    expect(mainPosition({ P413: [item('Q1369558')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q3446915')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q3522468')] })).toBe('DEF');
    // Added from the 29 November staging run's unmapped list (Panos read the labels).
    expect(mainPosition({ P413: [item('Q1109563')] })).toBe('MID'); // centre half (Pedri)
    expect(mainPosition({ P413: [item('Q65658786')] })).toBe('DEF'); // left-back (Zinchenko)
    expect(mainPosition({ P413: [item('Q114044295')] })).toBe('FWD'); // forward (Ghiggia)
    // Not a football position: still unmapped.
    expect(mainPosition({ P413: [item('Q763388')] })).toBeNull();
    // Other sports' positions don't count: handball goalkeeper, ice hockey forward.
    expect(mainPosition({ P413: [item('Q179789')] })).toBeNull();
    expect(mainPosition({ P413: [item('Q543457')] })).toBeNull();
    expect(mainPosition(undefined)).toBeNull();
    expect(mainPosition({ P413: [{ rank: 'normal', mainsnak: { snaktype: 'somevalue' } }] })).toBeNull();
  });

  it('a footballer: football first (player, manager or coach), or a real club career', () => {
    expect(isFootballer({ P106: [item('Q937857'), item('Q628099')] })).toBe(true);
    // Managers who played: Pep Guardiola, Xavi, Carlo Ancelotti.
    expect(isFootballer({ P106: [item('Q628099'), item('Q937857')] })).toBe(true);
    expect(isFootballer({ P106: [item('Q41583')] })).toBe(true);
    expect(isFootballer({ P106: [item('Q82955'), item('Q937857', 'preferred')] })).toBe(true);
    // Niels Bohr (physicist, one club), Viktor Orbán (politician), Sean Connery (actor): not players.
    expect(isFootballer({ P106: [item('Q169470'), item('Q937857')], P54: [stint(1903, 1905)] })).toBe(false);
    expect(isFootballer({ P106: [item('Q937857', 'deprecated'), item('Q33999')] })).toBe(false);
    // A wrong first occupation on a real player (Marco van Basten is a "Text Encoding
    // Initiative", Gignac a "plumber"): three or more teams is a career.
    const teams = [item('Q1'), item('Q2'), item('Q3')];
    expect(isFootballer({ P106: [item('Q780920'), item('Q937857')], P54: teams })).toBe(true);
    expect(isFootballer({ P106: [item('Q780920')], P54: [item('Q1'), item('Q1'), item('Q2')] })).toBe(false);
    expect(isFootballer({ P106: [item('Q780920')], P54: [...teams.slice(0, 2), item('Q3', 'deprecated')] })).toBe(false);
    expect(isFootballer({})).toBe(false);
  });

  it('takes country for sport before citizenship', () => {
    expect(nationalityId({ P27: [item('Q145')], P1532: [item('Q21')] })).toBe('Q21');
    expect(nationalityId({ P27: [item('Q145'), item('Q27', 'preferred')] })).toBe('Q27');
    expect(nationalityId({})).toBeNull();
  });

  it('reads the birth year', () => {
    expect(yearOf('+1982-01-14T00:00:00Z')).toBe(1982);
    expect(yearOf('-0100-01-01T00:00:00Z')).toBeNull();
    expect(yearOf(undefined)).toBeNull();
    expect(birthYear({ P569: [time('+1977-08-17T00:00:00Z')] })).toBe(1977);
    expect(birthYear({})).toBeNull();
  });

  it('works out years active from team stints', () => {
    expect(yearsActive(valdes.claims, 1982, 2026)).toEqual({ activeFrom: 2002, activeTo: 2017 });
    // Still playing: an open stint after the last end, born 26 years ago.
    expect(yearsActive({ P54: [stint(2016, 2019), stint(2022)] }, 2000, 2026)).toEqual({ activeFrom: 2016, activeTo: null });
    // An open stint but born 60 years ago: retired, the stint's start is the last year known.
    expect(yearsActive({ P54: [stint(1985, 1990), stint(1995)] }, 1966, 2026)).toEqual({ activeFrom: 1985, activeTo: 1995 });
    // An open stint before the last end (a loan without an end date): not still playing.
    expect(yearsActive({ P54: [stint(2010), stint(2011, 2020)] }, 1995, 2026)).toEqual({ activeFrom: 2010, activeTo: 2020 });
    // Impossible years are data errors and are ignored: year 1 (Roberto Carlos, Q429039, on
    // 28 November 2026), before the player was 10, or after next year.
    expect(yearsActive({ P54: [stint(1, 1992), stint(1992, 2016)] }, 1973, 2026)).toEqual({ activeFrom: 1992, activeTo: 2016 });
    expect(yearsActive({ P54: [stint(1975, 1990), stint(1991, 1999)] }, 1970, 2026)).toEqual({ activeFrom: 1991, activeTo: 1999 });
    expect(yearsActive({ P54: [stint(2001, 2010), stint(2011, 2999)] }, 1980, 2026)).toEqual({ activeFrom: 2001, activeTo: 2011 });
    expect(yearsActive({ P54: [stint(1800, 1849)] }, null, 2026)).toEqual({ activeFrom: null, activeTo: null });
    expect(yearsActive({}, 1990, 2026)).toEqual({ activeFrom: null, activeTo: null });
    expect(yearsActive({ P54: [stint(undefined, 2001)] }, 1980, 2026)).toEqual({ activeFrom: null, activeTo: 2001 });
  });

  it('leaves youth spells out of years active (P2094 youth football; bug hunt, 12 December)', () => {
    // Thiago Silva: Fluminense's youth side from 1998, his first senior club in 2002.
    const youth = item('Q1', 'normal', { P580: timeSnak(1998), P582: timeSnak(2002), P2094: [{ snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q599867' } } }] });
    const otherClass = item('Q1', 'normal', { P580: timeSnak(1999), P2094: [{ snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q1' } } }] });
    expect(yearsActive({ P54: [youth, stint(2002, 2004)] }, 1984, 2026)).toEqual({ activeFrom: 2002, activeTo: 2004 });
    // Nothing but a youth spell: its start, as before (nothing better is known).
    expect(yearsActive({ P54: [youth] }, 1984, 2026)).toEqual({ activeFrom: 1998, activeTo: 2002 });
    // Senior first teams only: Cristiano Ronaldo's Sporting B (2001) isn't his start.
    const reserve = item('Q2', 'normal', { P580: timeSnak(2001), P582: timeSnak(2002) });
    const senior = (id: string) => id !== 'Q2';
    expect(yearsActive({ P54: [reserve, stint(2002, 2003)] }, 1985, 2026, senior)).toEqual({ activeFrom: 2002, activeTo: 2003 });
    expect(yearsActive({ P54: [reserve, stint(2002, 2003)] }, 1985, 2026).activeFrom).toBe(2001);
    // Another competition class isn't a youth spell.
    expect(yearsActive({ P54: [otherClass, stint(2002, 2004)] }, 1984, 2026).activeFrom).toBe(1999);
  });

  it('matches the database search key: accents and case off, punctuation as spaces', () => {
    expect(searchKey('Víctor Valdés')).toBe('victor valdes');
    expect(searchKey("  N'Golo  Kanté-Jr. ")).toBe('n golo kante jr');
    expect(searchKey('Βίκτορ')).toBe('βικτορ');
  });

  it('keeps the English name and adds aliases without repeats', () => {
    expect(names(valdes)).toEqual({ name: 'Víctor Valdés', aliases: ['Victor Valdes Arribas', 'Βίκτορ Βαλδές'] });
    expect(names({ id: 'Q1', labels: { es: { value: 'Xavi' } } })).toEqual({ name: 'Xavi', aliases: [] });
    // No English label: a Latin-script language before Greek (Sergio Ramos came out "Σέρχιο Ράμος").
    expect(names({ id: 'Q1', labels: { el: { value: 'Σέρχιο Ράμος' }, es: { value: 'Sergio Ramos' } } }).name).toBe('Sergio Ramos');
    expect(names({ id: 'Q1', labels: { el: { value: 'Σέρχιο Ράμος' } } }).name).toBe('Σέρχιο Ράμος');
    expect(names({ id: 'Q1' })).toEqual({ name: null, aliases: [] });
    const many = { id: 'Q1', labels: { en: { value: 'A' } }, aliases: { en: Array.from({ length: 20 }, (_, i) => ({ value: `Alias ${i}` })) } };
    expect(names(many).aliases).toHaveLength(10);
  });
});

describe('countries and shirt colours', () => {
  const countries: Record<string, Entity> = {
    Q29: { id: 'Q29', labels: { en: { value: 'Spain' } }, claims: { P163: [item('Q48')], P297: [str('ES')] } },
    Q229: { id: 'Q229', labels: { el: { value: 'Κύπρος' } }, claims: { P163: [item('Q4')] } },
    Q99: { id: 'Q99', labels: { en: { value: 'Nowhere' } } },
  };
  const flags: Record<string, Entity> = {
    Q48: { id: 'Q48', claims: { P462: [item('Q3142'), item('Q943'), item('Q3142')] } },
    Q4: { id: 'Q4', claims: { P462: [item('Q23444'), item('Q1'), item('Q2'), item('Q3')] } },
  };
  const hex = (v: string): Entity => ({ id: 'Qc', claims: { P465: [{ rank: 'normal', mainsnak: { snaktype: 'value', datavalue: { type: 'string', value: v } } }] } });
  const colours: Record<string, Entity> = {
    Q3142: hex('aa151b'),
    Q943: hex('#F1BF00'),
    Q23444: hex('FFFFFF'),
    Q1: hex('D57800'),
    Q2: hex('4E5B31'),
    Q3: hex('000000'),
  };

  it('reads the flag, its colours and their hex', () => {
    expect(flagId(countries.Q29)).toBe('Q48');
    expect(flagId(undefined)).toBeNull();
    expect(colourIds(flags.Q48)).toEqual(['Q3142', 'Q943']);
    expect(colourHex(colours.Q3142)).toBe('#AA151B');
    expect(colourHex(hex('red'))).toBeNull();
    expect(colourHex(undefined)).toBeNull();
  });

  it('builds each country with up to three colours', () => {
    expect(buildCountries(countries, flags, colours)).toEqual({
      Q29: { name: 'Spain', code: 'ES', colours: ['#AA151B', '#F1BF00'] },
      Q229: { name: 'Κύπρος', code: null, colours: ['#FFFFFF', '#D57800', '#4E5B31'] },
      Q99: { name: 'Nowhere', code: null, colours: [] },
    });
  });
});

describe('building the rows', () => {
  const countries = { Q29: { name: 'Spain', code: 'ES', colours: ['#AA151B', '#F1BF00'] } };

  it('builds a row per usable player and reports the rest', () => {
    const entities: Record<string, Entity> = {
      Q9001: valdes,
      Q2: { id: 'Q2', labels: { en: { value: 'No Position' } }, claims: { P106: [item('Q937857')] } },
      Q7: {
        id: 'Q7',
        labels: { en: { value: 'Unmapped Position' } },
        claims: { P106: [item('Q937857')], P413: [item('Q715772'), item('Q201330', 'deprecated'), item('Q99999'), item('Q715772')] },
      },
      Q6: { id: 'Q6', labels: { en: { value: 'Niels Bohr' } }, claims: { P106: [item('Q169470'), item('Q937857')], P413: [item('Q201330')] } },
      Q3: { id: 'Q3', missing: '' },
      Q4: { id: 'Q4', claims: { P413: [item('Q201330')] } },
    };
    const built = buildFootballers(
      [{ id: 'Q9001', fame: 60 }, { id: 'Q2', fame: 50 }, { id: 'Q3', fame: 40 }, { id: 'Q4', fame: 35 }, { id: 'Q5', fame: 31 }, { id: 'Q6', fame: 30 }, { id: 'Q7', fame: 30 }],
      entities,
      countries,
      2026,
    );
    expect(built.rows).toEqual([
      {
        id: 'Q9001',
        name: 'Víctor Valdés',
        aliases: ['Victor Valdes Arribas', 'Βίκτορ Βαλδές'],
        nationalityId: 'Q29',
        nationalityName: 'Spain',
        countryCode: 'ES',
        position: 'GK',
        birthYear: 1982,
        activeFrom: 2002,
        activeTo: 2017,
        fame: 60,
        shirtColours: ['#AA151B', '#F1BF00'],
      },
    ]);
    expect(built.report).toEqual([
      'Q2 No Position: no position on Wikidata',
      'Q3: not found on Wikidata',
      'Q4: no name',
      'Q5: not found on Wikidata',
      "Q6 Niels Bohr: not mainly a footballer",
      'Q7 Unmapped Position: no position that maps to GK, DEF, MID or FWD (has Q715772, Q99999)',
    ]);
    // Every unmapped position item, with how many skipped players have it:
    // most first, then by number.
    expect(built.unmappedPositions).toEqual([
      { id: 'Q99999', players: 1 },
      { id: 'Q715772', players: 1 },
    ]);
  });

  it('counts each unmapped position item once per player, most used first', () => {
    const player = (id: string, positions: string[]): Entity => ({
      id,
      labels: { en: { value: id } },
      claims: { P106: [item('Q937857')], P413: positions.map((q) => item(q)) },
    });
    const built = buildFootballers(
      [{ id: 'Q11', fame: 40 }, { id: 'Q12', fame: 35 }, { id: 'Q13', fame: 30 }, { id: 'Q14', fame: 30 }],
      { Q11: player('Q11', ['Q500']), Q12: player('Q12', ['Q600', 'Q500']), Q13: player('Q13', ['Q500', 'Q500']), Q14: player('Q14', ['Q600', 'Q193592']) },
      countries,
      2026,
    );
    expect(built.rows.map((r) => r.id)).toEqual(['Q14']);
    expect(built.unmappedPositions).toEqual([
      { id: 'Q500', players: 3 },
      { id: 'Q600', players: 1 },
    ]);
  });

  it('applies the reviewed position overrides after the rule (bug hunt, 12 December)', () => {
    const player = (id: string, positions: string[]): Entity => ({
      id,
      labels: { en: { value: id } },
      claims: { P106: [item('Q937857')], P413: positions.map((q) => item(q)) },
    });
    // Mustafi: defender and midfielder twice by the rule, a centre-back by review;
    // Jorge Campos: goalkeeper and forward, a goalkeeper by review.
    const built = buildFootballers(
      [{ id: 'Q694014', fame: 40 }, { id: 'Q313761', fame: 36 }, { id: 'Q11571', fame: 215 }],
      {
        Q694014: player('Q694014', ['Q268258', 'Q193592', 'Q18691898']),
        Q313761: player('Q313761', ['Q201330', 'Q280658']),
        Q11571: player('Q11571', ['Q8025128', 'Q280658']),
      },
      countries,
      2026,
    );
    expect(built.rows.map((r) => [r.id, r.position])).toEqual([
      ['Q694014', 'DEF'],
      ['Q313761', 'GK'],
      ['Q11571', 'FWD'],
    ]);
    // Every override has a reason and a position.
    for (const [id, o] of Object.entries(POSITION_OVERRIDES)) {
      expect(id).toMatch(/^Q\d+$/);
      expect(['GK', 'DEF', 'MID', 'FWD']).toContain(o.position);
      expect(o.reason.length).toBeGreaterThan(0);
    }
  });

  it('reads which teams are senior first teams by id, for years active', () => {
    const teams: Record<string, Entity> = {
      Q1: { id: 'Q1', labels: { en: { value: 'Sporting CP' } }, claims: { P31: [item('Q476028')] } },
      Q2: { id: 'Q2', labels: { en: { value: 'Sporting CP B' } }, claims: { P31: [item('Q476028')] } },
      Q3: { id: 'Q3', labels: { en: { value: 'Portugal' } }, claims: { P31: [item('Q6979593')] } },
      Q4: { id: 'Q4', missing: '' },
    };
    const senior = seniorTeamCheck(teams, new Set(['Q6979593']));
    expect(['Q1', 'Q2', 'Q3', 'Q4', 'Q5'].map(senior)).toEqual([true, false, false, false, false]);
  });

  it('lists no unmapped positions when every player maps', () => {
    expect(buildFootballers([{ id: 'Q9001', fame: 60 }], { Q9001: valdes }, countries, 2026).unmappedPositions).toEqual([]);
  });

  it('leaves the nationality empty when the country is unknown', () => {
    const noCountry = { ...valdes, claims: { ...valdes.claims, P27: [] } };
    const built = buildFootballers([{ id: 'Q9001', fame: 60 }], { Q9001: noCountry }, countries, 2026);
    expect(built.rows[0]).toMatchObject({ nationalityId: null, nationalityName: null, countryCode: null, shirtColours: [] });
  });

  it('lists the countries the players need', () => {
    expect(countryIds({ a: valdes, b: { id: 'Q2', claims: { P1532: [item('Q21')] } }, c: { id: 'Q3' } })).toEqual(['Q21', 'Q29']);
  });
});

describe('the SQL', () => {
  const row = buildFootballers([{ id: 'Q9001', fame: 60 }], { Q9001: valdes }, {}, 2026).rows[0];

  it('imports in chunks inside one transaction', () => {
    const sql = toSql([row, { ...row, id: 'Q9002' }, { ...row, id: 'Q9003' }], '2026-11-28T00:00:00Z', 2);
    expect(sql).toMatch(/^-- Footballers import \(S21\), generated 2026-11-28T00:00:00Z from Wikidata \(CC0\)\. 3 footballer\(s\)\./);
    expect(sql.match(/select public\.import_footballers\(/g)).toHaveLength(2);
    expect(sql).toContain('begin;');
    expect(sql.trim().endsWith('commit;')).toBe(true);
    expect(sql).toContain('"name":"Víctor Valdés"');
  });

  it('picks a dollar-quote tag the data does not contain', () => {
    const sql = toSql([{ ...row, name: 'Bad $footballers$ name' }], 'now');
    expect(sql).toContain('$footballers_$');
  });
});

describe('retrying flaky calls', () => {
  it('retries until it works', async () => {
    const wait = jest.fn(async () => {});
    const call = jest.fn().mockRejectedValueOnce(new Error('502')).mockResolvedValueOnce('ok');
    await expect(withRetry(call, { wait })).resolves.toBe('ok');
    expect(call).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(2000);
  });

  it('waits as long as the server asks (Retry-After) when it says', async () => {
    const wait = jest.fn(async () => {});
    const limited = Object.assign(new Error('429'), { retryAfterMs: 30_000 });
    const call = jest.fn().mockRejectedValueOnce(limited).mockResolvedValueOnce('ok');
    await expect(withRetry(call, { wait })).resolves.toBe('ok');
    expect(wait).toHaveBeenCalledWith(30_000);
  });

  it('reads Retry-After in seconds, or not at all', () => {
    expect(retryAfterMs('12')).toBe(12_000);
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs('soon')).toBeUndefined();
  });

  it('gives up after the last try with the last error', async () => {
    const wait = jest.fn(async () => {});
    const call = jest.fn().mockRejectedValue(new Error('timeout'));
    await expect(withRetry(call, { wait, tries: 3 })).rejects.toThrow('timeout');
    expect(call).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });
});

describe('clubs for Career path (G2)', () => {
  const club = (id: string, start?: number, end?: number, rank: Statement['rank'] = 'normal') =>
    item(id, rank, {
      ...(start ? { P580: timeSnak(start) } : {}),
      ...(end ? { P582: timeSnak(end) } : {}),
    });
  const team = (id: string, label: string | null, kind = 'Q476028'): Entity => ({
    id,
    labels: label ? { en: { value: label } } : { fr: { value: `${id} fr` } },
    claims: { P31: [item(kind)] },
  });
  // National team, reserve team, academy: kinds that are never a senior club.
  const EXCLUDED = new Set(['Q6979593', 'Q1194951', 'Q2412834', 'Q134468886']);

  it('asks for every kind of national, reserve, youth and academy team', () => {
    const query = excludedTeamClassesQuery();
    expect(query).toContain('wdt:P279* ?root');
    // National sports team, reserve team, farm team, U-19 team, under-19
    // football team, association football academy.
    for (const root of ['Q1194951', 'Q2412834', 'Q31532', 'Q127433401', 'Q131453774', 'Q134468886']) {
      expect(query).toContain(`wd:${root}`);
    }
    expect(
      parseIds({
        results: {
          bindings: [
            { c: { value: 'http://www.wikidata.org/entity/Q6979593' } },
            { c: { value: 'http://www.wikidata.org/entity/Q1194951' } },
            { c: { value: 'http://www.wikidata.org/entity/L1' } },
            {},
          ],
        },
      }),
    ).toEqual(new Set(['Q6979593', 'Q1194951']));
  });

  it('orders spells by start year, then end year', () => {
    const claims = { P54: [club('Q3', 2010, 2012), club('Q1', 2000, 2005), club('Q2', 2005, 2010)] };
    expect(careerStints(claims, 1980, 2026).map((s) => s.clubId)).toEqual(['Q1', 'Q2', 'Q3']);
    const same = { P54: [club('Q2', 2005), club('Q1', 2005, 2006)] };
    expect(careerStints(same, 1980, 2026).map((s) => s.clubId)).toEqual(['Q1', 'Q2']);
  });

  it('merges back-to-back spells at the same club', () => {
    const claims = { P54: [club('Q1', 2000, 2003), club('Q1', 2003, 2006), club('Q2', 2006, 2008), club('Q1', 2008)] };
    expect(careerStints(claims, 1980, 2026)).toEqual([
      { clubId: 'Q1', from: 2000, to: 2006 },
      { clubId: 'Q2', from: 2006, to: 2008 },
      { clubId: 'Q1', from: 2008, to: null },
    ]);
  });

  it('drops spells with no start year, deprecated ones and impossible years', () => {
    const claims = {
      P54: [club('Q1', 2000, 2002), club('Q2'), club('Q3', 2003, 2004, 'deprecated'), club('Q4', 1), club('Q5', 2004, 2006)],
    };
    expect(careerStints(claims, 1980, 2026).map((s) => s.clubId)).toEqual(['Q1', 'Q5']);
    expect(careerStints(undefined, 1980, 2026)).toEqual([]);
  });

  it('leaves youth spells at a senior club out of the career (bug hunt, 12 December)', () => {
    const youth = item('Q1', 'normal', { P580: timeSnak(1995), P582: timeSnak(2002), P2094: [{ snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id: 'Q599867' } } }] });
    expect(careerStints({ P54: [youth, club('Q1', 2002, 2003), club('Q2', 2003, 2009)] }, 1985, 2026)).toEqual([
      { clubId: 'Q1', from: 2002, to: 2003 },
      { clubId: 'Q2', from: 2003, to: 2009 },
    ]);
  });

  it('never ends a spell before it starts (a Wikidata error: the end becomes the start)', () => {
    expect(careerStints({ P54: [club('Q1', 2005, 2004)] }, 1980, 2026)).toEqual([{ clubId: 'Q1', from: 2005, to: 2005 }]);
  });

  it('leaves out national, reserve and academy teams by their kind', () => {
    expect(isSeniorClub(team('Q42267', 'Spain', 'Q6979593'), 'Spain', EXCLUDED)).toBe(false);
    expect(isSeniorClub(team('Q1770361', 'Jong Ajax', 'Q2412834'), 'Jong Ajax', EXCLUDED)).toBe(false);
    expect(isSeniorClub(team('Q2593147', 'Manchester United F.C. Reserves and Academy', 'Q134468886'), 'Man Utd', EXCLUDED)).toBe(false);
    expect(isSeniorClub(team('Q7156', 'FC Barcelona'), 'FC Barcelona', EXCLUDED)).toBe(true);
    expect(isSeniorClub(undefined, 'Anything', EXCLUDED)).toBe(true);
  });

  it.each([
    'FC Barcelona C',
    'FC Barcelona B',
    'SK Rapid Wien II',
    'Borussia Dortmund II',
    'Sporting C.P. Youth and Academy',
    'Juventus F.C. Youth Sector',
    'Panathinaikos F.C. Academy',
    'Pachuca Reserves',
    'Gamba Osaka U-23',
    'Galatasaray U21',
    'Chicago Fire U-23',
    'Brazil Sub-20',
    'Jong PSV',
    'Real Madrid Castilla',
    'Inter Primavera',
    'FC Bayern Munich Amateure',
    'Watford F.C. Under-23s',
    'FC Zenit-2',
    'Portland Timbers 2',
    'Atlético Madrid Juvenil',
    'Bayern Munich Junior Team',
    'Scottish Football League XI',
    'Europe XI',
  ])('leaves out the reserve, youth or academy side %s by its name', (name) => {
    expect(isSeniorClub(team('Q5', name), name, EXCLUDED)).toBe(false);
  });

  it.each([
    'Boca Juniors',
    'Argentinos Juniors',
    'Junior de Barranquilla',
    'C.D. Olimpia',
    'Atlético Madrid',
    'BSC Young Boys',
    'Club Brugge',
    'Hannover 96',
    'Sydney Olympic FC',
    'SD Juvenil',
  ])(
    'keeps the senior club %s',
    (name) => {
      expect(isSeniorClub(team('Q5', name), name, EXCLUDED)).toBe(true);
    },
  );

  it('keeps senior clubs whose name only looks like a reserve side (Willem II)', () => {
    expect(SENIOR_CLUB_EXCEPTIONS.has('Q332664')).toBe(true);
    expect(isSeniorClub(team('Q871718', 'SC Ostbahn XI'), 'SC Ostbahn XI', EXCLUDED)).toBe(true);
    expect(isSeniorClub(team('Q332664', 'Willem II'), 'Willem II', EXCLUDED)).toBe(true);
    expect(isSeniorClub(team('Q6', 'Willem II'), 'Willem II', EXCLUDED)).toBe(false);
  });

  it('lists every team the players played for', () => {
    expect(teamIds({ a: { id: 'Q1', claims: { P54: [club('Q7', 2000), club('Q8', 2001)] } }, b: { id: 'Q2', claims: { P54: [club('Q7', 2002)] } } })).toEqual([
      'Q7',
      'Q8',
    ]);
  });

  it('builds the clubs: senior first teams only, loans kept, merged around a left-out spell', () => {
    const player: Entity = {
      id: 'Q9001',
      claims: {
        P569: [time('+1982-01-14T00:00:00Z')],
        P54: [
          club('Q20', 1998, 1999), // the club's C side
          club('Q21', 1999, 2000), // its reserve team, by kind
          club('Q10', 2000, 2004),
          club('Q90', 2001, 2002), // Spain U21
          club('Q10', 2004, 2005),
          // A loan is just another spell (P1642 is never read).
          item('Q11', 'normal', { P580: timeSnak(2005), P582: timeSnak(2006), P1642: [{ snaktype: 'value' }] }),
          club('Q12', 2006, 2008),
          club('Q13', 2008, 2009), // no English label: the first one there is
          club('Q14', 2009, 2010), // not found on Wikidata: skipped
        ],
      },
    };
    const teams = {
      Q10: team('Q10', 'Club Ten'),
      Q11: team('Q11', 'Loan Club'),
      Q12: team('Q12', 'Club Twelve'),
      Q13: team('Q13', null),
      Q20: team('Q20', 'Club Ten C'),
      Q21: team('Q21', 'Club Ten Atlètic', 'Q2412834'),
      Q90: team('Q90', 'Spain U21', 'Q6979593'),
    };
    const built = buildClubs(['Q9001', 'Q9002'], { Q9001: player }, teams, EXCLUDED, 2026);
    expect(built.rows).toEqual([
      {
        footballerId: 'Q9001',
        clubs: [
          { clubId: 'Q10', name: 'Club Ten', from: 2000, to: 2005 },
          { clubId: 'Q11', name: 'Loan Club', from: 2005, to: 2006 },
          { clubId: 'Q12', name: 'Club Twelve', from: 2006, to: 2008 },
          { clubId: 'Q13', name: 'Q13 fr', from: 2008, to: 2009 },
        ],
      },
      { footballerId: 'Q9002', clubs: [] },
    ]);
    expect(built.report).toEqual(['Q9001: team Q14 not found on Wikidata']);
  });

  it('writes the clubs SQL in one transaction', () => {
    const sql = clubsToSql([{ footballerId: 'Q1', clubs: [{ clubId: 'Q2', name: "O'Club $clubs$", from: 2000, to: null }] }], 'now');
    expect(sql).toContain('begin;');
    expect(sql).toContain('select public.import_footballer_clubs($clubs_$');
    expect(sql).toContain("O'Club $clubs$");
    expect(sql.trim().endsWith('commit;')).toBe(true);
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026): flags and badges.
describe('flags: a country code lib/flags understands', () => {
  it('reads ISO alpha-2 (P297), upper case, preferred first', () => {
    expect(countryCode({ id: 'Q29', claims: { P297: [str('es')] } })).toBe('ES');
    expect(countryCode({ id: 'Q1', claims: { P297: [str('XX', 'deprecated'), str('FR'), str('DE', 'preferred')] } })).toBe('DE');
    expect(countryCode({ id: 'Q1', claims: { P297: [str('ESP')] } })).toBeNull();
    expect(countryCode({ id: 'Q1' })).toBeNull();
    expect(countryCode(undefined)).toBeNull();
  });

  it('the home nations and the old countries come from the small table, before P297', () => {
    expect(countryCode({ id: 'Q21', claims: { P297: [str('GB')] } })).toBe('GB-ENG');
    expect(countryCode({ id: 'Q22' })).toBe('GB-SCT');
    expect(countryCode({ id: 'Q25' })).toBe('GB-WLS');
    expect(countryCode({ id: 'Q26' })).toBe('GB-NIR');
    expect(countryCode({ id: 'Q713750' })).toBe('FRG'); // West Germany
    expect(countryCode({ id: 'Q16957' })).toBe('DD'); // East Germany
    expect(countryCode({ id: 'Q15180' })).toBe('SU'); // Soviet Union
    expect(countryCode({ id: 'Q83286' })).toBe('YU'); // SFR Yugoslavia
    expect(countryCode({ id: 'Q33946' })).toBe('TCH'); // Czechoslovakia
    expect(countryCode({ id: 'Q55' })).toBe('NL'); // Netherlands (country within the Kingdom)
    expect(countryCode({ id: 'Q756617' })).toBe('DK'); // Kingdom of Denmark
  });

  it('the Netherlands (Q55) and the Kingdom of Denmark (Q756617) have no P297: the table gives NL and DK', () => {
    // As the Kingdom of the Netherlands (Q29999) and Denmark (Q35) get from P297.
    const raw: Record<string, Entity> = {
      Q55: { id: 'Q55', labels: { en: { value: 'Netherlands' } } },
      Q756617: { id: 'Q756617', labels: { en: { value: 'Kingdom of Denmark' } } },
    };
    const countries = buildCountries(raw, {}, {});
    const from = (nation: string) => ({ ...valdes, claims: { ...valdes.claims, P27: [item(nation)] } });
    const built = buildFootballers(
      [{ id: 'Q9001', fame: 60 }, { id: 'Q9002', fame: 50 }],
      { Q9001: from('Q55'), Q9002: { ...from('Q756617'), id: 'Q9002' } },
      countries,
      2026,
    );
    expect(built.rows.map((r) => [r.id, r.nationalityId, r.countryCode])).toEqual([
      ['Q9001', 'Q55', 'NL'],
      ['Q9002', 'Q756617', 'DK'],
    ]);
    expect(flagSvg('NL', 'round')).not.toBeNull();
    expect(flagSvg('DK', 'round')).not.toBeNull();
  });

  it('every code in the table has a flag in lib/flags', () => {
    for (const code of Object.values(HOME_NATION_CODES)) {
      expect(flagSvg(code, 'round')).not.toBeNull();
    }
  });

  it("a footballer gets their country's code", () => {
    const countries = { Q21: { name: 'England', code: 'GB-ENG', colours: [] } };
    const england = { ...valdes, claims: { ...valdes.claims, P27: [item('Q21')] } };
    expect(buildFootballers([{ id: 'Q9001', fame: 60 }], { Q9001: england }, countries, 2026).rows[0]).toMatchObject({
      nationalityName: 'England',
      countryCode: 'GB-ENG',
    });
  });
});

describe('club badges: short names and colours', () => {
  it('a short form of the name: never "Real Madrid Club de Fútbol"', () => {
    expect(shortClubName('Real Madrid Club de Fútbol')).toBe('Real Madrid');
    expect(shortClubName('Manchester United F.C.')).toBe('Manchester United');
    expect(shortClubName('FC Barcelona')).toBe('Barcelona');
    expect(shortClubName('Juventus FC')).toBe('Juventus');
    expect(shortClubName('Paris Saint-Germain FC')).toBe('Paris Saint-Germain');
    expect(shortClubName('AFC Ajax')).toBe('Ajax');
    expect(shortClubName('SSC Napoli')).toBe('Napoli');
    expect(shortClubName('S.C. Corinthians Paulista')).toBe('Corinthians Paulista');
    expect(shortClubName('Inter Miami CF')).toBe('Inter Miami');
    expect(shortClubName('Al Hilal SFC')).toBe('Al Hilal');
    expect(shortClubName('Futebol Clube do Porto')).toBe('Porto');
    // Nothing to take off, or nothing would be left: as it is.
    expect(shortClubName('Boca Juniors')).toBe('Boca Juniors');
    expect(shortClubName('Inter Milan')).toBe('Inter Milan');
    expect(shortClubName('FC')).toBe('FC');
  });

  it('never longer than 60 characters (clubs_short_name): cut after the last whole word', () => {
    const long = 'Associação Atlética Internacional de Bebedouro e Região Metropolitana';
    const short = shortClubName(long);
    expect(short.length).toBeLessThanOrEqual(60);
    expect(long.startsWith(short)).toBe(true);
    expect(short).toBe('Associação Atlética Internacional de Bebedouro e Região');
    // One word longer than 60: cut at 60.
    expect(shortClubName('X'.repeat(70))).toBe('X'.repeat(60));
    // 60 exactly stays as it is.
    expect(shortClubName('Y'.repeat(60))).toBe('Y'.repeat(60));
  });

  it("Wikidata's short name (P1813): English first, never an all-capitals code", () => {
    expect(
      wikidataShortName({ id: 'Q8682', claims: { P1813: [text('RMA', 'en'), text('Real Madrid', 'es'), text('Real Madrid CF', 'en')] } }),
    ).toBe('Real Madrid CF');
    expect(wikidataShortName({ id: 'Q1', claims: { P1813: [text('Barça', 'ca')] } })).toBe('Barça');
    expect(wikidataShortName({ id: 'Q1', claims: { P1813: [text('PSG', 'en')] } })).toBeNull();
    expect(wikidataShortName({ id: 'Q1', claims: { P1813: [text('Old', 'en', 'deprecated')] } })).toBeNull();
    expect(wikidataShortName({ id: 'Q1' })).toBeNull();
  });

  it("a club's colours (P6364), two at most; the report's counts", () => {
    const club: Entity = { id: 'Q8682', claims: { P6364: [item('Q23444'), item('Q1088'), item('Q23444'), item('Q3142')] } };
    expect(clubColourIds({ Q8682: club, Q2: { id: 'Q2' } })).toEqual(['Q1088', 'Q23444', 'Q3142']);
    const hex = (v: string): Entity => ({ id: 'Qc', claims: { P465: [str(v)] } });
    const info = buildClubInfo(
      ['Q8682', 'Q99', 'Q3'],
      {
        Q8682: {
          ...club,
          labels: { en: { value: 'Real Madrid Club de Fútbol' } },
          claims: { ...club.claims, P1813: [text('Real Madrid', 'en')] },
        },
        Q3: { id: 'Q3', labels: { en: { value: 'Sevilla FC' } } },
      },
      { Q23444: hex('FFFFFF'), Q1088: hex('00529f'), Q3142: hex('FF0000') },
    );
    expect(info.rows).toEqual([
      { clubId: 'Q8682', shortName: 'Real Madrid', colours: ['#FFFFFF', '#00529F'] },
      { clubId: 'Q3', shortName: 'Sevilla', colours: [] },
    ]);
    expect(info.fromWikidata).toBe(1);
    expect(info.shortened).toBe(1);
    expect(info.withColours).toBe(1);
  });

  it('writes the club badges SQL in one transaction', () => {
    const sql = clubInfoToSql([{ clubId: 'Q1', shortName: "O'Club $badges$", colours: [] }], 'now');
    expect(sql).toContain('begin;');
    expect(sql).toContain('select public.import_clubs($badges_$');
    expect(sql).toContain("O'Club $badges$");
    expect(sql.trim().endsWith('commit;')).toBe(true);
  });
});
