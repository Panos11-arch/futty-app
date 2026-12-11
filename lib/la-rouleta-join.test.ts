// Joining a public La Rouleta (10 December): the page's reads (la_rouleta_detail,
// then la_rouleta_quote for the per-player amount), who the caller is here
// (display only) and the two joins with every refusal in words.
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

import {
  canInviteTeams,
  cancelLaRouletaTeamPost,
  createLaRouletaTeamPost,
  fetchJoinPage,
  myRouletaTeam,
  joinLaRouletaPlayer,
  joinLaRouletaTeam,
  joinRole,
  perPlayerCents,
  quoteNeedsPremium,
  teamsIn,
  type JoinDetail,
  type JoinPage,
} from '@/lib/la-rouleta-join';
import type { LaRouletaQuote } from '@/lib/la-rouleta';
import type { MyTeam } from '@/lib/use-my-teams';

const detail = (over: Partial<JoinDetail> = {}): JoinDetail => ({
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Olympia Pitches',
  day: '2026-12-19',
  start_time: '18:00:00',
  end_time: '20:00:00',
  format: '5-a-side',
  signups_close_at: '2026-12-18T16:00:00Z',
  status: 'open',
  confirmed: false,
  is_public: true,
  team_cents: 6000,
  format_players: 5,
  teams: [
    { slot: 1, team_id: 'ta', name: 'Lions', captain_id: 'cap-a', counted: true, players: [{ profile_id: 'cap-a', name: 'A', status: 'pending' }] },
  ],
  ...over,
});
const quote = (over: Partial<LaRouletaQuote> = {}) =>
  ({ available: false, error: 'slot_full', pairs: [], team_cents: 6000, format_players: 5, player_cents: 1200, my_teams: [], ...over }) as LaRouletaQuote;
const mine = (id: string, role: string, over: Record<string, unknown> = {}): MyTeam =>
  ({ team: { id, name: `Team ${id}`, ...over }, role }) as unknown as MyTeam;

beforeEach(() => mockRpc.mockReset());

describe('fetchJoinPage', () => {
  it('reads the detail, then the quote for its venue, day, start and format', async () => {
    mockRpc.mockResolvedValueOnce({ data: detail(), error: null }).mockResolvedValueOnce({ data: quote(), error: null });
    const page = await fetchJoinPage('b1');
    expect(mockRpc).toHaveBeenNthCalledWith(1, 'la_rouleta_detail', { p_booking_id: 'b1' });
    expect(mockRpc).toHaveBeenNthCalledWith(2, 'la_rouleta_quote', {
      p_venue_id: 'v1',
      p_day: '2026-12-19',
      p_start: '18:00:00',
      p_format: '5-a-side',
    });
    expect(page.quote).toMatchObject({ player_cents: 1200 });
  });

  it('a failed quote leaves it out; a failed detail is the error line', async () => {
    mockRpc.mockResolvedValueOnce({ data: detail(), error: null }).mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect((await fetchJoinPage('b1')).quote).toBeNull();
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'not_found' } });
    await expect(fetchJoinPage('b1')).rejects.toThrow('Something went wrong. Try again.');
  });
});

describe('the amounts are the server’s', () => {
  const page = (q: LaRouletaQuote | null, d = detail()): JoinPage => ({ detail: d, quote: q });

  it('€12.00 each from the quote (spec 13: €60.00 a team, 5 players)', () => {
    expect(perPlayerCents(page(quote()))).toBe(1200);
  });

  it('none when the quote gave no amount, or its team amount differs from the booking’s', () => {
    expect(perPlayerCents(page(null))).toBeNull();
    expect(perPlayerCents(page({ available: false, error: 'venue_closed' } as LaRouletaQuote))).toBeNull();
    expect(perPlayerCents(page(quote({ team_cents: 6500, player_cents: 1300 })))).toBeNull();
  });

  it('Premium: the quote’s own check', () => {
    expect(quoteNeedsPremium(page(quote({ error: 'premium_required' })))).toBe(true);
    expect(quoteNeedsPremium(page(quote()))).toBe(false);
    expect(quoteNeedsPremium(page(null))).toBe(false);
  });

  it('teams in', () => {
    expect(teamsIn(detail())).toBe(1);
  });
});

describe('joinRole (display only)', () => {
  it('already in: his share is in a team, or he captains one that is in', () => {
    expect(joinRole(detail(), 'cap-a', [])).toEqual({ kind: 'in' });
  });

  it('a member of a team that is in: join his team’s spot', () => {
    expect(joinRole(detail(), 'me', [mine('tx', 'captain'), mine('ta', 'player')])).toEqual({
      kind: 'member',
      teamId: 'ta',
      teamName: 'Team ta',
    });
  });

  it('a captain of teams not in: join with one (deleted teams and plain memberships left out)', () => {
    expect(
      joinRole(detail(), 'me', [mine('t1', 'captain'), mine('t2', 'player'), mine('t3', 'captain', { deleted_at: '2026-12-01' }), mine('t4', 'captain')]),
    ).toEqual({ kind: 'captain', teams: [{ id: 't1', name: 'Team t1' }, { id: 't4', name: 'Team t4' }] });
  });

  it('neither', () => {
    expect(joinRole(detail(), 'me', [mine('t2', 'player')])).toEqual({ kind: 'none' });
    expect(joinRole(detail(), null, [])).toEqual({ kind: 'none' });
  });
});

describe('the joins', () => {
  it('join_la_rouleta_team and join_la_rouleta_player send only the booking and team', async () => {
    const joined = { booking_id: 'b1', share_id: 's1', slot: 2 };
    mockRpc.mockResolvedValue({ data: joined, error: null });
    expect(await joinLaRouletaTeam('b1', 't1')).toEqual({ joined });
    expect(mockRpc).toHaveBeenLastCalledWith('join_la_rouleta_team', { p_booking_id: 'b1', p_team_id: 't1' });
    expect(await joinLaRouletaPlayer('b1', 'ta')).toEqual({ joined });
    expect(mockRpc).toHaveBeenLastCalledWith('join_la_rouleta_player', { p_booking_id: 'b1', p_team_id: 'ta' });
  });

  it.each([
    ['la_rouleta_full', 'This La Rouleta already has 4 teams.'],
    ['signups_closed', 'Sign-ups have closed for this La Rouleta.'],
    ['not_invited', 'This La Rouleta is private. Ask for an invite.'],
    ['already_in_la_rouleta', 'You’re already in this La Rouleta.'],
    ['not_team_captain', 'Only the team’s captain can do this.'],
    ['premium_required', 'Every La Rouleta player needs Premium.'],
    ['team_full', 'This team is full.'],
    ['not_team_member', 'Only this team\'s members can join it.'],
    ['post_closed', 'This post has closed.'],
    ['no_free_spot', 'No free place in this team.'],
    ['nonsense', 'Something went wrong. Try again.'],
  ])('%s: its line', async (code, line) => {
    mockRpc.mockResolvedValue({ data: null, error: { message: code } });
    expect(await joinLaRouletaTeam('b1', 't1')).toEqual({ error: line, code });
    expect(await joinLaRouletaPlayer('b1', 'ta')).toEqual({ error: line, code });
  });
});

// Panos, 11 December: a team's public post, one team per player, and the
// booker's invites on this page.
describe('posts and team invites', () => {
  it('a post joiner sends the post too; a member sends none', async () => {
    const joined = { booking_id: 'b1', share_id: 's2', slot: 1 };
    mockRpc.mockResolvedValue({ data: joined, error: null });
    expect(await joinLaRouletaPlayer('b1', 'ta', 'post1')).toEqual({ joined });
    expect(mockRpc).toHaveBeenLastCalledWith('join_la_rouleta_player', { p_booking_id: 'b1', p_team_id: 'ta', p_post_id: 'post1' });
  });

  it('a captain posts his team\'s missing places: only the booking and team are sent', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'post1' }, error: null });
    expect(await createLaRouletaTeamPost('b1', 'ta')).toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('create_la_rouleta_team_post', { p_booking_id: 'b1', p_team_id: 'ta' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'team_full' } });
    expect(await createLaRouletaTeamPost('b1', 'ta')).toBe('This team is full.');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_team_captain' } });
    expect(await createLaRouletaTeamPost('b1', 'ta')).toBe('Only the team’s captain can do this.');
  });

  it('stopping the post', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await cancelLaRouletaTeamPost('post1')).toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('cancel_squad_post', { p_post_id: 'post1' });
  });

  it('the team the caller plays for: as captain, member, sub or post joiner', () => {
    const d = detail();
    expect(myRouletaTeam(d, 'cap-a')?.team_id).toBe('ta');
    expect(myRouletaTeam(detail({ teams: [{ ...d.teams[0], players: [{ profile_id: 'joiner', name: 'J', status: 'pending' }] }] }), 'joiner')?.team_id).toBe('ta');
    expect(myRouletaTeam(d, 'me')).toBeNull();
    expect(myRouletaTeam(d, null)).toBeNull();
  });

  it('the booker invites teams only while places are free and sign-ups open', () => {
    expect(canInviteTeams(detail({ is_booker: true }))).toBe(true);
    expect(canInviteTeams(detail({ is_booker: false }))).toBe(false);
    expect(canInviteTeams(detail({ is_booker: true, status: 'confirmed' }))).toBe(false);
    const four = [1, 2, 3, 4].map((slot) => ({ ...detail().teams[0], slot, team_id: `t${slot}` }));
    expect(canInviteTeams(detail({ is_booker: true, teams: four }))).toBe(false);
  });
});
