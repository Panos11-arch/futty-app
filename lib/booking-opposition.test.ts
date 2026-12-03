import {
  acceptOpposition,
  cancelFree,
  fetchNoOpponentChoices,
  fetchOppositionInvite,
  fetchPlayAsTeams,
  inviteOpposition,
  noOpponentCardLines,
  payOtherHalf,
  payWholeLabel,
  playWholeFromHolds,
  losersPayWholeLine,
  publishBooking,
  rosterBySide,
  searchTeams,
  sideRow,
  unpublishPost,
} from './booking-opposition';
import { v2Fixture } from './booking-opposition.fixtures';
import { describeBookingErrorMessage } from './booking-errors';
import { primeRules } from './rules.fixtures';

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (...a: unknown[]) => mockFrom(...a),
  },
}));
jest.mock('@/lib/edge-functions', () => ({ describeFunctionError: async (e: Error) => e.message }));

beforeEach(() => {
  jest.resetAllMocks();
  primeRules();
});

describe('the sides, in words', () => {
  it('each side: its captain (and team), how it pays, and whether he has paid or is held', () => {
    const [a, b] = v2Fixture().sides;
    expect(sideRow(a)).toEqual({ title: 'Side A · Andreas', subtitle: 'Pays for everyone', pill: 'held' });
    expect(sideRow(b)).toEqual({ title: 'Side B · Bambos (Lions)', subtitle: 'Pays for myself', pill: 'unpaid' });
    // S22 (b): without the team, for a screen that links it separately.
    expect(sideRow(b, { withTeam: false }).title).toBe('Side B · Bambos');
    expect(sideRow({ ...a, state: 'paid' }).pill).toBe('paid');
    expect(sideRow({ ...a, state: 'left' })).toEqual({ title: 'Side A · Andreas', subtitle: 'Left the game', pill: null });
  });

  it('splits the roster by side, in the roster’s order', () => {
    const roster = [{ share_id: 's1' }, { share_id: 's2' }, { share_id: 's3' }, { share_id: 's9' }];
    expect(rosterBySide(roster, v2Fixture().roster_sides)).toEqual({
      a: [{ share_id: 's1' }, { share_id: 's9' }],
      b: [{ share_id: 's2' }, { share_id: 's3' }],
    });
  });
});

describe('the no-opponent choice (spec 13 "No side B by 24 hours before kickoff")', () => {
  const info = { due: true, choice: null, pitch_cents: 2000, fee_cents: 275, amount_cents: 2275, choose_by: '2026-11-26T12:00:00Z' };

  it('says what to choose and by when, in Cyprus time, and the server’s amount (example 6a)', () => {
    expect(noOpponentCardLines(info)).toEqual({
      title: 'No opponent yet',
      deadline: 'Choose by Thu 26 Nov, 14:00',
      body: "Nobody has taken on your game. If you don't choose by then, it's cancelled free.",
    });
    expect(payWholeLabel(2275)).toBe('Pay €22.75 and play');
    expect(payWholeLabel(2400)).toBe('Pay €24.00 and play');
  });

  it('on Losers pay the holds pay for it: nothing more to pay (examples 12a and 12b)', () => {
    expect(payWholeLabel(0, true)).toBe('Play the whole pitch');
    expect(losersPayWholeLine({ losers_pay: true, taken_cents: 4550 })).toBe(
      "Your €45.50 hold is taken as the whole pitch's payment. Nothing more to pay.",
    );
    expect(losersPayWholeLine({ losers_pay: true, taken_cents: 480, player_cents: 480, guarantee_cents: 4000 })).toBe(
      'Each player pays €4.80 from their hold and the rest is released. We hold €40.00 on your card for unpaid spots.',
    );
    expect(losersPayWholeLine({ losers_pay: false, taken_cents: 4550 })).toBeNull();
    expect(losersPayWholeLine({})).toBeNull();
  });
});

describe('server calls', () => {
  it('invites players by username and teams by id', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'find_profile_by_username' ? { data: [{ id: 'p9', username: 'nikos' }], error: null } : { data: 2, error: null },
    );
    expect(await inviteOpposition('b1', { usernames: ['nikos'], teamIds: ['t1'], sideATeamId: 'a1' })).toEqual({ sent: 2 });
    expect(mockRpc).toHaveBeenCalledWith('invite_opposition', {
      p_booking_id: 'b1',
      p_profile_ids: ['p9'],
      p_team_ids: ['t1'],
      p_side_a_team_id: 'a1',
    });
  });

  it('S20A: "Play as" goes only with invited teams; No team is null', async () => {
    mockRpc.mockResolvedValue({ data: 1, error: null });
    await inviteOpposition('b1', { usernames: [], teamIds: ['t1'], sideATeamId: null });
    expect(mockRpc).toHaveBeenLastCalledWith('invite_opposition', {
      p_booking_id: 'b1',
      p_profile_ids: [],
      p_team_ids: ['t1'],
      p_side_a_team_id: null,
    });
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'find_profile_by_username' ? { data: [{ id: 'p9' }], error: null } : { data: 1, error: null },
    );
    await inviteOpposition('b1', { usernames: ['nikos'], teamIds: [], sideATeamId: 'a1' });
    expect(mockRpc.mock.calls.at(-1)).toEqual(['invite_opposition', { p_booking_id: 'b1', p_profile_ids: ['p9'], p_team_ids: [] }]);
  });

  it('S20A: the teams he can play as, with the one to prefill, from the server', async () => {
    const rows = [
      { team_id: 'a1', name: 'Apollon', is_default: true },
      { team_id: 'a2', name: 'Omonia', is_default: false },
    ];
    mockRpc.mockResolvedValue({ data: rows, error: null });
    expect(await fetchPlayAsTeams('b1')).toEqual(rows);
    expect(mockRpc).toHaveBeenCalledWith('my_play_as_teams', { p_booking_id: 'b1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_your_booking' } });
    await expect(fetchPlayAsTeams('b1')).rejects.toThrow(describeBookingErrorMessage('not_your_booking'));
  });

  it('an unknown username is named, and nothing is sent', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    expect(await inviteOpposition('b1', { usernames: ['ghost'], teamIds: [] })).toEqual({ error: 'No player called ghost.' });
    expect(mockRpc).not.toHaveBeenCalledWith('invite_opposition', expect.anything());
  });

  it('a refusal is in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'opposition_closed' } });
    expect(await inviteOpposition('b1', { usernames: [], teamIds: ['t1'] })).toEqual({
      error: describeBookingErrorMessage('opposition_closed'),
    });
  });

  it("R1: searches teams on the server from one character, in the server's order", async () => {
    const rows = [
      { id: 't2', name: 'Strovolos', city: 'Nicosia', kit_colour: 'kitGreen', is_member: true, is_followed: false },
      { id: 't1', name: 'AEK Stars', city: null, kit_colour: null, is_member: false, is_followed: false },
    ];
    mockRpc.mockResolvedValue({ data: rows, error: null });
    expect(await searchTeams(' s ')).toEqual(rows);
    expect(mockRpc).toHaveBeenCalledWith('search_teams', { p_query: 's', p_limit: 20 });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('ignores the old followed set (the server orders) and passes a limit', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await searchTeams('apo', new Set(['t2']), 5)).toEqual([]);
    expect(mockRpc).toHaveBeenCalledWith('search_teams', { p_query: 'apo', p_limit: 5 });
  });

  it('a blank search asks the server nothing', async () => {
    expect(await searchTeams('   ')).toEqual([]);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a failed team search throws', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_authenticated' } });
    await expect(searchTeams('s')).rejects.toThrow();
  });

  it('finds the invite, and accepts it with a way to pay; the server returns the share to pay', async () => {
    mockRpc.mockResolvedValueOnce({ data: [{ invite_id: 'i1', found: false }, { invite_id: 'i2', found: true }], error: null });
    expect(await fetchOppositionInvite('i2')).toEqual({ invite_id: 'i2', found: true });
    mockRpc.mockResolvedValueOnce({ data: { booking_id: 'b1', share_id: 's9', amount_cents: 2275 }, error: null });
    expect(await acceptOpposition('i2', 'pay_all')).toEqual({ accepted: { booking_id: 'b1', share_id: 's9', amount_cents: 2275 } });
    expect(mockRpc).toHaveBeenLastCalledWith('accept_opposition', { p_invite_id: 'i2', p_mode: 'pay_all' });
  });

  it('B1d: a Losers pay game is accepted knowingly', async () => {
    mockRpc.mockResolvedValueOnce({ data: { booking_id: 'b1', share_id: 's9', amount_cents: 960 }, error: null });
    await acceptOpposition('i2', 'each_pays_responsible', true);
    expect(mockRpc).toHaveBeenLastCalledWith('accept_opposition', {
      p_invite_id: 'i2',
      p_mode: 'each_pays_responsible',
      p_losers_pay: true,
    });
  });

  it('an invite that is gone is an error', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await expect(fetchOppositionInvite('i9')).rejects.toThrow('This invite is no longer open.');
  });

  it('another captain was first: "Opposition found"', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'opposition_found' } });
    expect(await acceptOpposition('i1', 'pay_all')).toEqual({ error: 'Opposition found. Another captain accepted first.' });
  });

  it('cancel free, publish and unpublish go to the server', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'post1' }, error: null });
    expect(await cancelFree('b1')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('booking_no_opponent_choice', { p_booking_id: 'b1', p_choice: 'cancel' });
    expect(await publishBooking('b1', 'opposition')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('publish_booking', { p_booking_id: 'b1', p_kind: 'opposition' });
    expect(await unpublishPost('post1')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('unpublish_post', { p_post_id: 'post1' });
  });

  it('"Pay the whole pitch and play" on Losers pay is one server call, no payment sheet', async () => {
    mockRpc.mockResolvedValue({ data: { result: 'play_whole' }, error: null });
    expect(await playWholeFromHolds('b1')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('booking_no_opponent_choice', { p_booking_id: 'b1', p_choice: 'play_whole' });
    expect(mockInvoke).not.toHaveBeenCalled();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'choice_closed' } });
    expect(await playWholeFromHolds('b1')).toEqual(expect.any(String));
  });

  it('Home’s choices', async () => {
    mockRpc.mockResolvedValue({ data: [{ booking_id: 'b1', amount_cents: 2275 }], error: null });
    expect(await fetchNoOpponentChoices()).toEqual([{ booking_id: 'b1', amount_cents: 2275 }]);
    expect(mockRpc).toHaveBeenCalledWith('my_no_opponent_choices');
  });

  it('"Pay the whole pitch and play": the server’s payment in Stripe’s sheet', async () => {
    mockInvoke.mockResolvedValue({ data: { clientSecret: 'pi_secret', amountCents: 2275 }, error: null });
    const sheet = { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue({}) };
    expect(await payOtherHalf('b1', sheet)).toEqual({ status: 'paid' });
    expect(mockInvoke).toHaveBeenCalledWith('pay-other-half', { body: { bookingId: 'b1' } });
    expect(sheet.init).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_secret' }));
  });

  it('closing the sheet changes nothing; a refusal is in words', async () => {
    mockInvoke.mockResolvedValue({ data: { clientSecret: 'pi_secret' }, error: null });
    const closed = { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue({ error: { code: 'Canceled', message: 'x' } }) };
    expect(await payOtherHalf('b1', closed)).toEqual({ status: 'cancelled' });
    mockInvoke.mockResolvedValue({ data: null, error: new Error('choice_closed') });
    expect(await payOtherHalf('b1', closed)).toEqual({ status: 'error', message: describeBookingErrorMessage('choice_closed') });
  });
});

describe('the Booking v2 refusals in words', () => {
  it.each([
    ['opposition_found', 'Opposition found. Another captain accepted first.'],
    ['opposition_closed', 'Invites close 24 hours before kickoff.'],
    ['not_invited', "You weren't invited to this game."],
    ['not_half_pitch', 'Only a half pitch has an opposition.'],
    ['booking_not_confirmed', 'Your booking is still confirming. Try again in a minute.'],
    ['side_not_paid', 'Pay for your side first, then publish.'],
    ['booking_full', 'Every spot is taken.'],
    ['not_your_post', "That's not your post."],
  ])('%s', (code, words) => {
    expect(describeBookingErrorMessage(code)).toBe(words);
  });
});

describe('the no-opponent card, on Home and the booking (wording decided by Panos, 2 December)', () => {
  it('the deadline is the server’s, in Cyprus time, and the line says it once', () => {
    expect(noOpponentCardLines({ choose_by: '2026-11-26T12:00:00Z' })).toEqual({
      title: 'No opponent yet',
      deadline: 'Choose by Thu 26 Nov, 14:00',
      body: "Nobody has taken on your game. If you don't choose by then, it's cancelled free.",
    });
  });

  it('across midnight in Cyprus, the Cyprus day', () => {
    expect(noOpponentCardLines({ choose_by: '2026-07-01T22:30:00Z' }).deadline).toBe('Choose by Thu 2 Jul, 01:30');
  });
});
