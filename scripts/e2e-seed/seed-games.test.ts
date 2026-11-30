// Step 10 of the seed, G3 (seedGames): the e2e Grid for today and tomorrow,
// a board the e2e footballers can fill (every square an answer, 9 different
// footballers), so .maestro/flows/grid.yaml always finds a Grid to play.
import type { SupabaseClient } from '@supabase/supabase-js';

import { E2E_FOOTBALLER_CLUBS, E2E_FOOTBALLERS, E2E_GRID, type E2eGridCategory } from './footballers';
import { E2E_DUO_EMAILS, E2E_DUO_WIN, E2E_HELD_QUIZ_EMAILS, seedGames, seedGridDuo, seedHeldQuiz, seedLeaderboardPlay } from './seed';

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

describe('seedHeldQuiz (G4b, reward-video.yaml)', () => {
  const ids = new Map([
    ['e2e-ios-1@e2e.futty.app', 'ios-1'],
    ['e2e-ios-2@e2e.futty.app', 'ios-2'],
    ['e2e-android-2@e2e.futty.app', 'android-2'],
  ]);

  function fakeAdmin(failOn: string | null = null) {
    const calls: unknown[] = [];
    const result = (what: string, data: unknown = null) =>
      Promise.resolve(failOn === what ? { data: null, error: { message: 'nope' } } : { data, error: null });
    const chain = (table: string, op: string) => {
      const filters: unknown[] = [];
      const q = {
        in: (col: string, v: unknown) => (filters.push([col, v]), q),
        eq: (col: string, v: unknown) => (filters.push([col, v]), q),
        single: () => {
          calls.push({ table, op, filters });
          return result(table, { board: { questions: [{ answer: 0 }, { answer: 3 }, { answer: 2 }, { answer: 1 }] } });
        },
        then: (resolve: (v: unknown) => void) => {
          calls.push({ table, op, filters });
          return result(table).then(resolve);
        },
      };
      return q;
    };
    const admin = {
      from: (table: string) => ({ delete: () => chain(table, 'delete'), select: () => chain(table, 'select') }),
      rpc: (fn: string, args: unknown) => {
        calls.push({ rpc: fn, args });
        return result(fn);
      },
    };
    return { admin: admin as unknown as SupabaseClient, calls };
  }

  it('the second login of each platform', () => {
    expect(E2E_HELD_QUIZ_EMAILS).toEqual(['e2e-ios-2@e2e.futty.app', 'e2e-android-2@e2e.futty.app']);
  });

  it("clears today's (Cyprus) quiz plays of those logins only, then loses the quiz with three wrong answers", async () => {
    const { admin, calls } = fakeAdmin();
    const now = new Date('2026-11-29T23:30:00Z');
    await seedHeldQuiz(admin, ids, now);
    const at = now.toISOString();
    expect(calls[0]).toEqual({
      table: 'game_plays',
      op: 'delete',
      filters: [['profile_id', ['ios-2', 'android-2']], ['game_id', 'quiz'], ['day', '2026-11-30']],
    });
    expect(calls).toContainEqual({ rpc: 'game_start_for', args: { p_profile_id: 'ios-2', p_game_id: 'quiz', p_now: at } });
    const answers = calls.filter((c) => (c as { rpc?: string }).rpc === 'game_quiz_answer_for');
    expect(answers).toEqual(
      ['ios-2', 'android-2'].flatMap((p) => [
        { rpc: 'game_quiz_answer_for', args: { p_profile_id: p, p_question: 0, p_option: 1, p_now: at } },
        { rpc: 'game_quiz_answer_for', args: { p_profile_id: p, p_question: 1, p_option: 0, p_now: at } },
        { rpc: 'game_quiz_answer_for', args: { p_profile_id: p, p_question: 2, p_option: 3, p_now: at } },
      ]),
    );
  });

  it('stops on a refusal', async () => {
    await expect(seedHeldQuiz(fakeAdmin('game_quiz_answer_for').admin, ids, new Date())).rejects.toThrow('losing the e2e quiz');
    await expect(seedHeldQuiz(fakeAdmin('game_plays').admin, ids, new Date())).rejects.toThrow('clearing the e2e quiz plays');
  });

  it('stops without the logins', async () => {
    await expect(seedHeldQuiz(fakeAdmin().admin, new Map(), new Date())).rejects.toThrow('no e2e logins');
  });
});

describe('seedLeaderboardPlay (G5, games-leaderboard.yaml)', () => {
  const ids = new Map([
    ['e2e-ios-1@e2e.futty.app', 'ios-1'],
    ['e2e-ios-2@e2e.futty.app', 'ios-2'],
    ['e2e-android-2@e2e.futty.app', 'android-2'],
  ]);

  function fakeAdmin(failOn: string | null = null) {
    const calls: unknown[] = [];
    const result = (what: string, data: unknown = null) =>
      Promise.resolve(failOn === what ? { data: null, error: { message: 'nope' } } : { data, error: null });
    const chain = (table: string, op: string) => {
      const filters: unknown[] = [];
      const q = {
        in: (col: string, v: unknown) => (filters.push([col, v]), q),
        eq: (col: string, v: unknown) => (filters.push([col, v]), q),
        single: () => {
          calls.push({ table, op, filters });
          return result(table, { footballer_id: 'Q100' });
        },
        then: (resolve: (v: unknown) => void) => {
          calls.push({ table, op, filters });
          return result(table).then(resolve);
        },
      };
      return q;
    };
    const admin = {
      from: (table: string) => ({ delete: () => chain(table, 'delete'), select: () => chain(table, 'select') }),
      rpc: (fn: string, args: unknown) => {
        calls.push({ rpc: fn, args });
        return result(fn);
      },
    };
    return { admin: admin as unknown as SupabaseClient, calls };
  }

  it("clears today's (Cyprus) guess plays of the second logins only, then wins on the first clue", async () => {
    const { admin, calls } = fakeAdmin();
    const now = new Date('2026-11-29T23:30:00Z');
    await seedLeaderboardPlay(admin, ids, now);
    const at = now.toISOString();
    expect(calls[0]).toEqual({
      table: 'game_plays',
      op: 'delete',
      filters: [['profile_id', ['ios-2', 'android-2']], ['game_id', 'guess_player'], ['day', '2026-11-30']],
    });
    expect(calls).toContainEqual({
      table: 'daily_puzzles',
      op: 'select',
      filters: [['game_id', 'guess_player'], ['day', '2026-11-30']],
    });
    expect(calls.filter((c) => (c as { rpc?: string }).rpc)).toEqual([
      { rpc: 'game_start_for', args: { p_profile_id: 'ios-2', p_game_id: 'guess_player', p_now: at } },
      { rpc: 'game_start_for', args: { p_profile_id: 'android-2', p_game_id: 'guess_player', p_now: at } },
      { rpc: 'game_guess_for', args: { p_profile_id: 'ios-2', p_game_id: 'guess_player', p_footballer_id: 'Q100', p_now: at } },
      { rpc: 'game_guess_for', args: { p_profile_id: 'android-2', p_game_id: 'guess_player', p_footballer_id: 'Q100', p_now: at } },
    ]);
  });

  it('stops on a refusal', async () => {
    await expect(seedLeaderboardPlay(fakeAdmin('game_guess_for').admin, ids, new Date())).rejects.toThrow('winning the e2e guess');
    await expect(seedLeaderboardPlay(fakeAdmin('game_plays').admin, ids, new Date())).rejects.toThrow('clearing the e2e guess plays');
  });

  it('stops without the logins', async () => {
    await expect(seedLeaderboardPlay(fakeAdmin().admin, new Map(), new Date())).rejects.toThrow('no e2e logins');
  });
});

// Futty Games v2: the Grid for two (grid-duo.yaml) plays a friend game to a
// win on a board it knows: the e2e Grid, queued for each platform's first
// login (grid_duo_next_boards; grid_duo_start uses it once).
describe('seedGridDuo (grid-duo.yaml)', () => {
  const ids = new Map([
    ['e2e-ios-1@e2e.futty.app', 'ios-1'],
    ['e2e-android-1@e2e.futty.app', 'android-1'],
    ['e2e-ios-2@e2e.futty.app', 'ios-2'],
  ]);

  function fakeAdmin(fail = false) {
    const calls: { table: string; rows: unknown; options: unknown }[] = [];
    const admin = {
      from: (table: string) => ({
        upsert: (rows: unknown, options: unknown) => {
          calls.push({ table, rows, options });
          return Promise.resolve(fail ? { data: null, error: { message: 'nope' } } : { data: null, error: null });
        },
      }),
    };
    return { admin: admin as unknown as SupabaseClient, calls };
  }

  it("queues the e2e Grid for each platform's first login, replacing an unused one", async () => {
    expect(E2E_DUO_EMAILS).toEqual(['e2e-ios-1@e2e.futty.app', 'e2e-android-1@e2e.futty.app']);
    const { admin, calls } = fakeAdmin();
    await seedGridDuo(admin, ids);
    expect(calls).toEqual([
      {
        table: 'grid_duo_next_boards',
        rows: [
          { profile_id: 'ios-1', board: E2E_GRID },
          { profile_id: 'android-1', board: E2E_GRID },
        ],
        options: { onConflict: 'profile_id' },
      },
    ]);
  });

  it('stops on a refusal, or with no logins', async () => {
    await expect(seedGridDuo(fakeAdmin(true).admin, ids)).rejects.toThrow('queueing the e2e Grid for two');
    await expect(seedGridDuo(fakeAdmin().admin, new Map())).rejects.toThrow('no e2e logins');
  });

  it("the flow's answers: X's three fit the top row, O's miss doesn't fit", () => {
    const square = (s: number) => [E2E_GRID.rows[Math.floor(s / 3)], E2E_GRID.cols[s % 3]] as const;
    for (const { square: s, id } of E2E_DUO_WIN.x) {
      const [row, col] = square(s);
      expect(fits(id, row) && fits(id, col)).toBe(true);
    }
    expect(E2E_DUO_WIN.x.map((m) => m.square)).toEqual([0, 1, 2]);
    const [row, col] = square(E2E_DUO_WIN.oMiss.square);
    expect(fits(E2E_DUO_WIN.oMiss.id, row) && fits(E2E_DUO_WIN.oMiss.id, col)).toBe(false);
    // The search finds each by what the flow types, first.
    for (const m of [...E2E_DUO_WIN.x, E2E_DUO_WIN.oMiss]) {
      const f = E2E_FOOTBALLERS.find((x) => x.id === m.id)!;
      expect(f.name.toLowerCase()).toContain(m.type.toLowerCase());
    }
  });
});
