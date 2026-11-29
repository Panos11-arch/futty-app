// Step 10 of the seed, G3 (seedGames): the e2e Grid for today and tomorrow,
// a board the e2e footballers can fill (every square an answer, 9 different
// footballers), so .maestro/flows/grid.yaml always finds a Grid to play.
import type { SupabaseClient } from '@supabase/supabase-js';

import { E2E_FOOTBALLER_CLUBS, E2E_FOOTBALLERS, E2E_GRID, type E2eGridCategory } from './footballers';
import { seedGames } from './seed';

function fits(id: string, category: E2eGridCategory): boolean {
  const footballer = E2E_FOOTBALLERS.find((f) => f.id === id);
  if (!footballer) return false;
  if (category.kind === 'club') {
    return E2E_FOOTBALLER_CLUBS.some((r) => r.footballerId === id && r.clubs.some((c) => c.clubId === category.id));
  }
  if (category.kind === 'nation') return footballer.nationalityId === category.id;
  return footballer.position === category.id;
}

/** Footballers per square, and whether 9 different ones can fill them (augmenting paths). */
function solve(board: typeof E2E_GRID) {
  const answers = Array.from({ length: 9 }, (_, s) =>
    E2E_FOOTBALLERS.filter((f) => fits(f.id, board.rows[Math.floor(s / 3)]) && fits(f.id, board.cols[s % 3])).map((f) => f.id),
  );
  const owner = new Map<string, number>();
  const place = (s: number, seen: Set<string>): boolean => {
    for (const id of answers[s]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const other = owner.get(id);
      if (other === undefined || place(other, seen)) {
        owner.set(id, s);
        return true;
      }
    }
    return false;
  };
  const matched = answers.every((_, s) => place(s, new Set()));
  return { answers, matched };
}

describe('the e2e Grid (G3)', () => {
  it('is 3 different clubs by 3 different nations, at most one a position', () => {
    expect(E2E_GRID.rows.map((r) => r.kind)).toEqual(['club', 'club', 'club']);
    expect(new Set(E2E_GRID.rows.map((r) => r.id)).size).toBe(3);
    expect(E2E_GRID.cols.every((c) => c.kind === 'nation' || c.kind === 'position')).toBe(true);
    expect(E2E_GRID.cols.filter((c) => c.kind === 'position').length).toBeLessThanOrEqual(1);
    expect(new Set(E2E_GRID.cols.map((c) => c.id)).size).toBe(3);
  });

  it('has an answer in every square, and 9 different e2e footballers can fill it', () => {
    const { answers, matched } = solve(E2E_GRID);
    for (const a of answers) expect(a.length).toBeGreaterThan(0);
    expect(matched).toBe(true);
  });

  it('the check refuses a board they can’t fill', () => {
    const impossible = { ...E2E_GRID, cols: [E2E_GRID.cols[0], E2E_GRID.cols[1], { kind: 'nation' as const, id: 'Q34', name: 'Sweden' }] };
    // Zlatan (Sweden) played for Barcelona and PSG, not Real Madrid.
    expect(solve(impossible).answers[2]).toEqual([]);
  });
});

describe('seedGames', () => {
  function fakeAdmin(fail = false) {
    const calls: { table: string; rows: unknown; options: unknown }[] = [];
    const admin = {
      from: (table: string) => ({
        upsert: (rows: unknown, options: unknown) => {
          calls.push({ table, rows, options });
          return Promise.resolve(fail ? { data: null, error: { message: 'impossible_grid' } } : { data: null, error: null });
        },
      }),
    };
    return { admin: admin as unknown as SupabaseClient, calls };
  }

  it('stores the e2e Grid for today and tomorrow in Cyprus, never replacing one already there', async () => {
    const { admin, calls } = fakeAdmin();
    // 23:30 UTC on 29 November is already 30 November in Cyprus.
    await seedGames(admin, new Date('2026-11-29T23:30:00Z'));
    expect(calls).toEqual([
      {
        table: 'daily_puzzles',
        rows: [
          { game_id: 'grid', day: '2026-11-30', board: E2E_GRID },
          { game_id: 'grid', day: '2026-12-01', board: E2E_GRID },
        ],
        options: { onConflict: 'game_id,day', ignoreDuplicates: true },
      },
    ]);
  });

  it('stops on a refusal', async () => {
    const { admin } = fakeAdmin(true);
    await expect(seedGames(admin, new Date('2026-11-29T10:00:00Z'))).rejects.toThrow('storing the e2e grid');
  });
});
