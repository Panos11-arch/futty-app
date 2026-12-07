// E1: the EFEK reads and writes call the server's functions with their ids
// only (never a count, a name check or a limit the server trusts), shape what
// comes back, say each refusal in one line (English and Greek), and share the
// team link the way every Futty invite does.
import { Linking, Share } from 'react-native';

import { i18n } from '@/lib/i18n';
import {
  acceptedShare,
  describeEfekError,
  efekShareMessage,
  efekTeamHref,
  efekTeamLink,
  inviteToEfekTeam,
  invitesLeft,
  leaveEfekTeam,
  loadEfekFriends,
  loadEfekTeam,
  loadEfekTournament,
  moreToReach,
  removeEfekPlayer,
  shareEfekLink,
  signUpEfekTeam,
} from '@/lib/match/efek-api';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockCopy = jest.fn();
jest.mock('@/lib/clipboard', () => ({ copyText: (t: string) => mockCopy(t) }));

beforeEach(() => {
  mockRpc.mockReset();
  mockCopy.mockReset();
  void i18n.changeLanguage('en');
});

describe('the server calls', () => {
  it('loads the card, or null when no EFEK tournament runs', async () => {
    mockRpc.mockResolvedValueOnce({ data: { id: 't1', teams: [] }, error: null });
    expect(await loadEfekTournament()).toEqual({ id: 't1', teams: [] });
    expect(mockRpc).toHaveBeenCalledWith('efek_tournament', {});
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await loadEfekTournament()).toBeNull();
  });

  it('signs up with the tournament and the trimmed name only', async () => {
    mockRpc.mockResolvedValueOnce({ data: 'team-1', error: null });
    expect(await signUpEfekTeam('t1', '  Soton FC ')).toEqual({ teamId: 'team-1' });
    expect(mockRpc).toHaveBeenCalledWith('efek_sign_up', { p_tournament_id: 't1', p_team_name: 'Soton FC' });
  });

  it('passes a refusal through as its code', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'team_name_taken' } });
    expect(await signUpEfekTeam('t1', 'x')).toEqual({ error: 'team_name_taken' });
  });

  it('a network failure is "network"', async () => {
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    expect(await loadEfekTeam('team-1')).toEqual({ error: 'network' });
  });

  it('the team page, the friends, the link, invite, remove and leave', async () => {
    mockRpc.mockResolvedValue({ data: { ok: 1 }, error: null });
    await loadEfekTeam('team-1');
    expect(mockRpc).toHaveBeenLastCalledWith('efek_my_team', { p_team_id: 'team-1' });
    mockRpc.mockResolvedValueOnce({ data: [{ id: 'f1' }], error: null });
    expect(await loadEfekFriends('team-1')).toEqual([{ id: 'f1' }]);
    expect(mockRpc).toHaveBeenLastCalledWith('efek_invite_friends', { p_team_id: 'team-1' });
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await loadEfekFriends('team-1')).toEqual([]);
    mockRpc.mockResolvedValueOnce({ data: 'Xk82pQa9Lm', error: null });
    expect(await efekTeamLink('team-1')).toEqual({ url: 'https://futty.app/i/Xk82pQa9Lm' });
    expect(mockRpc).toHaveBeenLastCalledWith('my_team_invite_link', { p_team_id: 'team-1' });
    expect(await inviteToEfekTeam('team-1', 'p1')).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenLastCalledWith('invite_team_member', { p_team_id: 'team-1', p_profile_id: 'p1' });
    expect(await removeEfekPlayer('team-1', 'p1')).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenLastCalledWith('remove_team_member', { p_team_id: 'team-1', p_profile_id: 'p1' });
    expect(await leaveEfekTeam('team-1')).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenLastCalledWith('leave_team', { p_team_id: 'team-1' });
  });
});

describe('the counts the screens show', () => {
  it('invites left: 18 less players and open invites', () => {
    expect(invitesLeft({ accepted: 7, waiting: 5, maxPlayers: 18 })).toBe(6);
    expect(invitesLeft({ accepted: 18, waiting: 0, maxPlayers: 18 })).toBe(0);
    expect(invitesLeft({ accepted: 12, waiting: 9, maxPlayers: 18 })).toBe(0);
  });

  it('more to reach 11, never below 0', () => {
    expect(moreToReach({ accepted: 7, minPlayers: 11 })).toBe(4);
    expect(moreToReach({ accepted: 14, minPlayers: 11 })).toBe(0);
  });

  it('the bar', () => {
    expect(acceptedShare({ accepted: 9, maxPlayers: 18 })).toBe(0.5);
    expect(acceptedShare({ accepted: 18, maxPlayers: 18 })).toBe(1);
    expect(acceptedShare({ accepted: 3, maxPlayers: 0 })).toBe(0);
  });

  it('the team page route', () => {
    expect(efekTeamHref('team-1')).toEqual({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-1' } });
  });
});

describe('refusals in one line', () => {
  it.each([
    ['already_in_efek_team', 'You’re already in an EFEK team.', 'Είσαι ήδη σε ομάδα ΕΦΕΚ.'],
    ['team_full', 'This team is full.', 'Αυτή η ομάδα είναι γεμάτη.'],
    ['team_name_taken', 'This team name already exists.', 'Αυτό το όνομα ομάδας υπάρχει ήδη.'],
    ['something_new', 'That didn’t go through. Try again.', 'Δεν ολοκληρώθηκε. Δοκίμασε ξανά.'],
  ])('%s', async (code, english, greek) => {
    expect(describeEfekError(code)).toBe(english);
    await i18n.changeLanguage('el');
    expect(describeEfekError(code)).toBe(greek);
  });

  it('every refusal is at most 10 words', () => {
    for (const code of ['already_in_efek_team', 'team_full', 'team_name_taken', 'name_required', 'registration_closed',
      'not_found', 'not_captain', 'already_invited', 'already_on_team', 'blocked', 'captain_must_pass', 'network', 'generic']) {
      expect(describeEfekError(code).split(/\s+/).length).toBeLessThanOrEqual(10);
    }
  });
});

describe('sharing the team link (decision 7)', () => {
  const url = 'https://futty.app/i/Xk82pQa9Lm';
  let open: jest.SpyInstance;
  let share: jest.SpyInstance;
  beforeEach(() => {
    open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  });
  afterEach(() => jest.restoreAllMocks());

  it('the message names the team and carries the link', () => {
    expect(efekShareMessage('Soton FC', url)).toBe(`Join Soton FC in the EFEK tournament on Futty: ${url}`);
  });

  it('Copy puts the link on the clipboard', async () => {
    await shareEfekLink('copy', 'Soton FC', url);
    expect(mockCopy).toHaveBeenCalledWith(url);
    expect(open).not.toHaveBeenCalled();
  });

  it('WhatsApp and Messages open with the message written', async () => {
    const message = encodeURIComponent(efekShareMessage('Soton FC', url));
    await shareEfekLink('whatsapp', 'Soton FC', url);
    expect(open).toHaveBeenLastCalledWith(`whatsapp://send?text=${message}`);
    await shareEfekLink('messages', 'Soton FC', url);
    expect(open).toHaveBeenLastCalledWith(`sms:?&body=${message}`);
  });

  it('Instagram copies the link and opens Instagram', async () => {
    await shareEfekLink('instagram', 'Soton FC', url);
    expect(mockCopy).toHaveBeenCalledWith(url);
    expect(open).toHaveBeenLastCalledWith('instagram://app');
  });

  it('More is the phone’s share sheet, and so is an app that won’t open', async () => {
    await shareEfekLink('more', 'Soton FC', url);
    expect(share).toHaveBeenLastCalledWith({ message: efekShareMessage('Soton FC', url) });
    share.mockClear();
    open.mockRejectedValueOnce(new Error('no app'));
    await shareEfekLink('whatsapp', 'Soton FC', url);
    expect(share).toHaveBeenCalledTimes(1);
  });
});
