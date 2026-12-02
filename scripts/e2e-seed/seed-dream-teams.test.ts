// Step 10 of the seed (seedDreamTeams, S21): the footballers through the real
// import, their clubs (G2 Career path), then only the e2e logins' dream teams
// cleared.
import type { SupabaseClient } from '@supabase/supabase-js';

import { normalizeFlagCode } from '@/lib/flags';

import { E2E_FOOTBALLER_CLUBS, E2E_FOOTBALLERS } from './footballers';
import { seedDreamTeams } from './seed';

type Call = { what: string; payload?: unknown };

function fakeAdmin(failOn?: string) {
  const calls: Call[] = [];
  const answer = (what: string) =>
    Promise.resolve(failOn === what ? { data: null, error: { message: 'boom' } } : { data: 39, error: null });
  const admin = {
    rpc: (fn: string, args: unknown) => {
      calls.push({ what: `rpc.${fn}`, payload: args });
      return answer(`rpc.${fn}`);
    },
    from: (table: string) => ({
      delete: () => ({
        in: (column: string, values: unknown) => {
          calls.push({ what: `${table}.delete`, payload: { column, values } });
          return answer(`${table}.delete`);
        },
      }),
    }),
  };
  return { admin: admin as unknown as SupabaseClient, calls };
}

const ids = new Map([
  ['e2e-ios-1@e2e.futty.app', 'ios-1'],
  ['e2e-android-1@e2e.futty.app', 'android-1'],
]);

describe('seedDreamTeams', () => {
  it('imports the footballers and their clubs, then clears only the e2e logins’ dream teams', async () => {
    const { admin, calls } = fakeAdmin();
    await seedDreamTeams(admin, ids);
    expect(calls).toEqual([
      { what: 'rpc.import_footballers', payload: { p_rows: E2E_FOOTBALLERS } },
      { what: 'rpc.import_footballer_clubs', payload: { p_rows: E2E_FOOTBALLER_CLUBS } },
      { what: 'dream_teams.delete', payload: { column: 'owner_id', values: ['ios-1', 'android-1'] } },
    ]);
  });

  it('stops with no logins rather than clearing anything', async () => {
    const { admin, calls } = fakeAdmin();
    await expect(seedDreamTeams(admin, new Map())).rejects.toThrow('no e2e logins');
    expect(calls).toEqual([]);
  });

  it('stops when the import fails, before clearing', async () => {
    const { admin, calls } = fakeAdmin('rpc.import_footballers');
    await expect(seedDreamTeams(admin, ids)).rejects.toThrow('importing the e2e footballers');
    expect(calls.map((c) => c.what)).toEqual(['rpc.import_footballers']);
  });

  it('stops when the clubs import fails, before clearing', async () => {
    const { admin, calls } = fakeAdmin('rpc.import_footballer_clubs');
    await expect(seedDreamTeams(admin, ids)).rejects.toThrow('importing the e2e footballer clubs');
    expect(calls.map((c) => c.what)).toEqual(['rpc.import_footballers', 'rpc.import_footballer_clubs']);
  });
});

describe('the e2e footballers', () => {
  it('are enough to auto-fill 11-a-side and its bench, with Víctor Valdés for the search', () => {
    const count = (p: string) => E2E_FOOTBALLERS.filter((f) => f.position === p).length;
    expect(count('GK')).toBeGreaterThanOrEqual(2);
    expect(count('DEF')).toBeGreaterThanOrEqual(5);
    expect(count('MID')).toBeGreaterThanOrEqual(5);
    expect(count('FWD')).toBeGreaterThanOrEqual(4);
    expect(E2E_FOOTBALLERS.some((f) => f.name === 'Víctor Valdés')).toBe(true);
  });

  it('are valid rows for import_footballers', () => {
    const ids = E2E_FOOTBALLERS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of E2E_FOOTBALLERS) {
      expect(f.id).toMatch(/^Q[1-9][0-9]*$/);
      expect(['GK', 'DEF', 'MID', 'FWD']).toContain(f.position);
      expect(normalizeFlagCode(f.countryCode)).toBe(f.countryCode);
      expect(f.shirtColours.length).toBeLessThanOrEqual(3);
      for (const c of f.shirtColours) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});

describe('the e2e footballer clubs (G2 Career path)', () => {
  it('belong to the e2e footballers, with enough careers for a daily puzzle', () => {
    const ids = new Set(E2E_FOOTBALLERS.map((f) => f.id));
    for (const row of E2E_FOOTBALLER_CLUBS) expect(ids.has(row.footballerId)).toBe(true);
    expect(E2E_FOOTBALLER_CLUBS.filter((r) => r.clubs.length >= 3).length).toBeGreaterThanOrEqual(10);
  });

  it('are valid rows for import_footballer_clubs, in career order', () => {
    for (const row of E2E_FOOTBALLER_CLUBS) {
      let last = 0;
      for (const club of row.clubs) {
        expect(club.clubId).toMatch(/^Q[1-9][0-9]*$/);
        expect(club.name.trim().length).toBeGreaterThan(0);
        expect(club.from).not.toBeNull();
        expect(club.from!).toBeGreaterThanOrEqual(last);
        if (club.to !== null) expect(club.to).toBeGreaterThanOrEqual(club.from!);
        last = club.from!;
      }
    }
  });
});
