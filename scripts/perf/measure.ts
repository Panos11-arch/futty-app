// Step A (speed): times the server calls of the slow screens on the LOCAL
// database, with a realistic amount of seeded data.
//
//   npx supabase db start
//   npx --yes tsx@4.20.6 scripts/perf/measure.ts before      # saves scripts/perf/results/before.json
//   ... apply the new migrations locally ...
//   npx --yes tsx@4.20.6 scripts/perf/measure.ts after       # saves after.json and prints before/after
//
// It runs psql inside the local Supabase database container (no psql needed
// on the machine): loads supabase/tests/helpers.sql, seed.sql and cases.sql
// in one transaction, times each case with EXPLAIN ANALYZE (median of 7 runs
// after a warm-up) as a signed-in player, and rolls everything back, so the
// database is left exactly as it was.
//
// Local only: it never takes a URL, and refuses a container that isn't the
// local Supabase database.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type CaseResult = { screen: string; name: string; ms: number | null; rows: number | null; error: string | null };

const ROOT = path.join(__dirname, '..', '..');
const RESULTS = path.join(__dirname, 'results');

/** The local database container: supabase_db_<project_id> from supabase/config.toml. */
export function localContainer(configToml: string): string {
  const match = /^project_id\s*=\s*"([^"]+)"/m.exec(configToml);
  if (!match) throw new Error('No project_id in supabase/config.toml');
  return `supabase_db_${match[1]}`;
}

/** Parses psql -tA -F'|' output lines: screen|name|ms|rows|error. */
export function parseResults(output: string): CaseResult[] {
  return output
    .split(/\r?\n/)
    .filter((line) => line.startsWith('@@|'))
    .map((line) => {
      const [, screen, name, ms, rows, error] = line.split('|');
      return {
        screen,
        name,
        ms: ms === '' ? null : Number(ms),
        rows: rows === '' ? null : Number(rows),
        error: error === '' || error === undefined ? null : error,
      };
    });
}

function fmt(ms: number | null, error: string | null): string {
  if (error) return `error: ${error}`;
  return ms === null ? '–' : `${ms.toFixed(2)} ms`;
}

/** A markdown table; with `before`, a before/after table with the speed-up. */
export function table(after: CaseResult[], before?: CaseResult[]): string {
  if (!before) {
    return [
      '| Screen | Call | Time | Rows |',
      '| :-- | :-- | --: | --: |',
      ...after.map((r) => `| ${r.screen} | ${r.name} | ${fmt(r.ms, r.error)} | ${r.rows ?? ''} |`),
    ].join('\n');
  }
  const byKey = new Map(before.map((r) => [`${r.screen}|${r.name}`, r]));
  return [
    '| Screen | Call | Before | After | Faster |',
    '| :-- | :-- | --: | --: | --: |',
    ...after.map((r) => {
      const b = byKey.get(`${r.screen}|${r.name}`);
      const x = b?.ms && r.ms ? `${(b.ms / r.ms).toFixed(1)}×` : '';
      return `| ${r.screen} | ${r.name} | ${b ? fmt(b.ms, b.error) : 'new'} | ${fmt(r.ms, r.error)} | ${x} |`;
    }),
  ].join('\n');
}

function docker(args: string[], input?: string): string {
  return execFileSync('docker', args, {
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
}

function main() {
  const label = process.argv[2] ?? 'run';
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error('The label is letters, digits and dashes');
  const container = localContainer(readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8'));
  const running = docker(['ps', '--format', '{{.Names}}']).split(/\r?\n/);
  if (!running.includes(container)) throw new Error(`${container} isn't running: npx supabase db start`);

  const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
  const script = [
    '\\set ON_ERROR_STOP 1',
    'begin;',
    '\\o /dev/null',
    read('supabase/tests/helpers.sql'),
    read('scripts/perf/seed.sql'),
    read('scripts/perf/cases.sql'),
    '\\o',
    "select '@@', c.screen, c.name, t.ms, t.rows, t.error from perf.cases c cross join lateral perf.time_case(c.sql) t order by c.sort;",
    'rollback;',
  ].join('\n');
  const output = docker(['exec', '-i', container, 'psql', '-U', 'postgres', '-q', '-tA', '-F', '|', '-v', 'ON_ERROR_STOP=1'], script);
  const results = parseResults(output);
  if (results.length === 0) throw new Error(`No results:\n${output}`);

  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(path.join(RESULTS, `${label}.json`), JSON.stringify(results, null, 2) + '\n');
  const beforePath = path.join(RESULTS, 'before.json');
  const before = label !== 'before' && existsSync(beforePath) ? (JSON.parse(readFileSync(beforePath, 'utf8')) as CaseResult[]) : undefined;
  console.log(table(results, before));
}

if (typeof require !== 'undefined' && require.main === module) main();
