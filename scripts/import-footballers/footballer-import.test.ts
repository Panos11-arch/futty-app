import {
  batches,
  birthYear,
  buildCountries,
  buildFootballers,
  colourHex,
  colourIds,
  countryIds,
  type Entity,
  flagId,
  isFootballer,
  listQuery,
  mainPosition,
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

const item = (id: string, rank: Statement['rank'] = 'normal', qualifiers?: Statement['qualifiers']): Statement => ({
  rank,
  mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id } } },
  ...(qualifiers ? { qualifiers } : {}),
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
  it('takes the first preferred position that maps, ignoring deprecated ones', () => {
    expect(mainPosition({ P413: [item('Q280658'), item('Q193592', 'preferred')] })).toBe('MID');
    expect(mainPosition({ P413: [item('Q201330', 'deprecated'), item('Q268258')] })).toBe('DEF');
    expect(mainPosition({ P413: [item('Q715772'), item('Q11681748')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q715772')] })).toBeNull();
    // Kevin De Bruyne (Q357984) is a "10" (Q23806) on Wikidata; generic items count too.
    expect(mainPosition({ P413: [item('Q23806')] })).toBe('MID');
    expect(mainPosition({ P413: [item('Q172964')] })).toBe('GK');
    expect(mainPosition({ P413: [item('Q1369558')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q3446915')] })).toBe('FWD');
    expect(mainPosition({ P413: [item('Q3522468')] })).toBe('DEF');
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
    Q29: { id: 'Q29', labels: { en: { value: 'Spain' } }, claims: { P163: [item('Q48')] } },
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
      Q29: { name: 'Spain', colours: ['#AA151B', '#F1BF00'] },
      Q229: { name: 'Κύπρος', colours: ['#FFFFFF', '#D57800', '#4E5B31'] },
      Q99: { name: 'Nowhere', colours: [] },
    });
  });
});

describe('building the rows', () => {
  const countries = { Q29: { name: 'Spain', colours: ['#AA151B', '#F1BF00'] } };

  it('builds a row per usable player and reports the rest', () => {
    const entities: Record<string, Entity> = {
      Q9001: valdes,
      Q2: { id: 'Q2', labels: { en: { value: 'No Position' } }, claims: { P106: [item('Q937857')] } },
      Q6: { id: 'Q6', labels: { en: { value: 'Niels Bohr' } }, claims: { P106: [item('Q169470'), item('Q937857')], P413: [item('Q201330')] } },
      Q3: { id: 'Q3', missing: '' },
      Q4: { id: 'Q4', claims: { P413: [item('Q201330')] } },
    };
    const built = buildFootballers(
      [{ id: 'Q9001', fame: 60 }, { id: 'Q2', fame: 50 }, { id: 'Q3', fame: 40 }, { id: 'Q4', fame: 35 }, { id: 'Q5', fame: 31 }, { id: 'Q6', fame: 30 }],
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
        position: 'GK',
        birthYear: 1982,
        activeFrom: 2002,
        activeTo: 2017,
        fame: 60,
        shirtColours: ['#AA151B', '#F1BF00'],
      },
    ]);
    expect(built.report).toEqual([
      'Q2 No Position: no position that maps to GK, DEF, MID or FWD',
      'Q3: not found on Wikidata',
      'Q4: no name',
      'Q5: not found on Wikidata',
      "Q6 Niels Bohr: not mainly a footballer",
    ]);
  });

  it('leaves the nationality empty when the country is unknown', () => {
    const noCountry = { ...valdes, claims: { ...valdes.claims, P27: [] } };
    const built = buildFootballers([{ id: 'Q9001', fame: 60 }], { Q9001: noCountry }, countries, 2026);
    expect(built.rows[0]).toMatchObject({ nationalityId: null, nationalityName: null, shirtColours: [] });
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
