import { isBootWinner, myWouldHaveWon, skippedTopScorers } from '@/lib/match/awards';
import type { CompetitionAwards, GoldenBoot } from '@/lib/match/competition-api';

const look = { avatarStyle: null, avatarKitColour: null, avatarNumber: null, avatarIllustration: null };
const scorer = (id: string, goals: number, rank: number, eligible: boolean) => ({
  ...look,
  profileId: id,
  name: id.toUpperCase(),
  teamId: 't',
  teamName: 'Tigers',
  goals,
  matches: 3,
  assists: 0,
  rank,
  eligible,
});

const boot: GoldenBoot = {
  winners: [scorer('b', 4, 2, true)],
  list: [scorer('a', 6, 1, false), scorer('b', 4, 2, true), scorer('c', 3, 3, true)],
  wouldHaveWon: ['a'],
};

const awards = (over: Partial<CompetitionAwards> = {}): CompetitionAwards => ({
  premiumOnly: true,
  finished: true,
  matchdays: [],
  player: null,
  playerList: [{ ...look, profileId: 'a', name: 'A', rank: 1, teamId: 't', teamName: 'Tigers', rating: 8.94, matches: 3, eligible: false }],
  playerWouldHaveWon: ['a'],
  team: null,
  goldenBoot: boot,
  ...over,
});

describe('myWouldHaveWon', () => {
  it('the skipped top scorer and best rating: both awards, with their numbers', () => {
    expect(myWouldHaveWon(awards(), 'a')).toEqual([
      { award: 'goldenBoot', goals: 6 },
      { award: 'player', rating: 8.94 },
    ]);
  });

  it('nobody else, signed out, no awards or a running tournament: none', () => {
    expect(myWouldHaveWon(awards(), 'b')).toEqual([]);
    expect(myWouldHaveWon(awards(), null)).toEqual([]);
    expect(myWouldHaveWon(null, 'a')).toEqual([]);
    expect(myWouldHaveWon(awards({ finished: false }), 'a')).toEqual([]);
  });

  it('one award only, and an older server without the new keys', () => {
    expect(myWouldHaveWon(awards({ playerWouldHaveWon: [] }), 'a')).toEqual([{ award: 'goldenBoot', goals: 6 }]);
    expect(myWouldHaveWon(awards({ goldenBoot: null }), 'a')).toEqual([{ award: 'player', rating: 8.94 }]);
    expect(myWouldHaveWon({ premiumOnly: false, matchdays: [], player: null, team: null }, 'a')).toEqual([]);
  });

  it('a skipped id missing from its list (blocked) gives no card', () => {
    expect(myWouldHaveWon(awards({ goldenBoot: { ...boot, list: [] }, playerList: [] }), 'a')).toEqual([]);
  });
});

describe('the scorers list', () => {
  it('the skipped top scorers, for the note', () => {
    expect(skippedTopScorers(boot).map((r) => r.profileId)).toEqual(['a']);
    expect(skippedTopScorers({ ...boot, wouldHaveWon: [] })).toEqual([]);
    expect(skippedTopScorers(null)).toEqual([]);
  });

  it('the winners, a shared Boot included', () => {
    expect(isBootWinner(boot, 'b')).toBe(true);
    expect(isBootWinner(boot, 'a')).toBe(false);
    const shared = { ...boot, winners: [scorer('b', 4, 2, true), scorer('c', 4, 2, true)] };
    expect(['a', 'b', 'c'].filter((id) => isBootWinner(shared, id))).toEqual(['b', 'c']);
  });
});
