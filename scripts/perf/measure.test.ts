import { localContainer, parseResults, table } from './measure';

describe('scripts/perf/measure', () => {
  it('names the local database container from config.toml', () => {
    expect(localContainer('# x\nproject_id = "futty-app"\n')).toBe('supabase_db_futty-app');
    expect(() => localContainer('nothing here')).toThrow('No project_id');
  });

  it('reads only the marked psql lines', () => {
    const out = ['NOTICE: noise', '@@|Home|my_owed|6.33|1|', '@@|Home|broken|||boom', ''].join('\n');
    expect(parseResults(out)).toEqual([
      { screen: 'Home', name: 'my_owed', ms: 6.33, rows: 1, error: null },
      { screen: 'Home', name: 'broken', ms: null, rows: null, error: 'boom' },
    ]);
  });

  it('prints one run, or before and after with the speed-up', () => {
    const before = [{ screen: 'Profile', name: 'my_venues', ms: 47.57, rows: 4, error: null }];
    const after = [
      { screen: 'Profile', name: 'my_venues', ms: 0.92, rows: 4, error: null },
      { screen: 'Profile', name: 'new call', ms: 1, rows: 1, error: null },
    ];
    expect(table(before)).toContain('| Profile | my_venues | 47.57 ms | 4 |');
    const both = table(after, before);
    expect(both).toContain('| Profile | my_venues | 47.57 ms | 0.92 ms | 51.7× |');
    expect(both).toContain('| Profile | new call | new | 1.00 ms |  |');
  });
});
