// S20A (c): futty.app/i invite links (spec 13 "Player invites", the
// futty.app/i line). The server makes, resets and redeems the links; the app
// builds the URL and the messages, keeps a code opened while signed out, and
// says each result in one line.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Share } from 'react-native';

import {
  clearPendingInviteCode,
  CODE_PATTERN,
  describeRedeem,
  futtyInviteMessage,
  inviteLinkUrl,
  myInviteLink,
  redeemInviteLink,
  resetInviteLinks,
  savePendingInviteCode,
  shareBookingWithLink,
  shareFuttyInvite,
  takePendingInviteCode,
  withGameLink,
} from '@/lib/invite-links';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

const CODE = 'Ab3dE6gH9k';

beforeEach(async () => {
  jest.restoreAllMocks();
  mockRpc.mockReset();
  await AsyncStorage.clear();
});

describe('the link', () => {
  it('is https://futty.app/i/<code>', () => {
    expect(inviteLinkUrl(CODE)).toBe('https://futty.app/i/Ab3dE6gH9k');
  });

  it('a code is 10 base62 characters', () => {
    expect(CODE_PATTERN.test(CODE)).toBe(true);
    for (const bad of ['', 'Ab3dE6gH9', 'Ab3dE6gH9kX', 'Ab3dE6gH9-', 'Ab3dE6gH 9', '../../etc1']) {
      expect(CODE_PATTERN.test(bad)).toBe(false);
    }
  });

  it('the Invite to Futty message', () => {
    expect(futtyInviteMessage('https://futty.app/i/Ab3dE6gH9k')).toBe(
      'Join me on Futty to book pitches and play: https://futty.app/i/Ab3dE6gH9k',
    );
  });

  it('the booking Share: the same text, then the link', () => {
    expect(withGameLink('Football at Arena, Sat 12:00.', 'https://futty.app/i/Ab3dE6gH9k')).toBe(
      'Football at Arena, Sat 12:00.\nhttps://futty.app/i/Ab3dE6gH9k',
    );
  });
});

describe('the server calls', () => {
  it('myInviteLink: the plain link, or the game link for a booking', async () => {
    mockRpc.mockResolvedValue({ data: CODE, error: null });
    expect(await myInviteLink()).toEqual({ code: CODE });
    expect(mockRpc).toHaveBeenLastCalledWith('my_invite_link', {});
    expect(await myInviteLink('b1')).toEqual({ code: CODE });
    expect(mockRpc).toHaveBeenLastCalledWith('my_invite_link', { p_booking_id: 'b1' });
  });

  it('myInviteLink: an error, or no code, is an error', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'too_young' } });
    expect(await myInviteLink()).toEqual({ error: 'too_young' });
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await myInviteLink()).toEqual({ error: 'no_code' });
  });

  it('resetInviteLinks: how many went', async () => {
    mockRpc.mockResolvedValueOnce({ data: 2, error: null });
    expect(await resetInviteLinks()).toEqual({ revoked: 2 });
    expect(mockRpc).toHaveBeenLastCalledWith('reset_invite_links');
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await resetInviteLinks()).toEqual({ error: 'boom' });
  });

  it('redeemInviteLink: a result with its owner', async () => {
    mockRpc.mockResolvedValue({ data: { result: 'request_sent', ownerId: 'p1', ownerUsername: 'ann' }, error: null });
    expect(await redeemInviteLink(CODE)).toEqual({ result: 'request_sent', ownerId: 'p1', ownerUsername: 'ann' });
    expect(mockRpc).toHaveBeenLastCalledWith('redeem_invite_link', { p_code: CODE });
  });

  it('redeemInviteLink: a refusal names nobody', async () => {
    mockRpc.mockResolvedValue({ data: { error: 'blocked' }, error: null });
    expect(await redeemInviteLink(CODE)).toEqual({ result: 'blocked', ownerId: null, ownerUsername: null });
  });

  it('redeemInviteLink: no date of birth yet is needs_dob, naming nobody', async () => {
    mockRpc.mockResolvedValue({ data: { error: 'needs_dob' }, error: null });
    expect(await redeemInviteLink(CODE)).toEqual({ result: 'needs_dob', ownerId: null, ownerUsername: null });
  });

  it('redeemInviteLink: a malformed code is link_not_found without calling the server', async () => {
    expect(await redeemInviteLink('nope')).toEqual({ result: 'link_not_found', ownerId: null, ownerUsername: null });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('redeemInviteLink: a failed call is an error', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    expect(await redeemInviteLink(CODE)).toEqual({ error: 'network' });
  });
});

describe('describeRedeem: one line for each result and error', () => {
  it.each([
    ['request_sent', 'Friend request sent.'],
    ['already_requested', 'Friend request already sent.'],
    ['request_incoming', 'They already asked you. Accept in Friends.'],
    ['already_friends', 'You’re already friends.'],
    ['game_invite_sent', 'Game invite sent. Check your notifications.'],
    ['already_in_booking', 'You’re already in this game.'],
    ['already_invited', 'You’re already invited to this game.'],
    ['player_left_game', 'You left this game.'],
    ['link_not_found', 'This link no longer works. Ask for a new one.'],
    ['own_link', 'This is your own invite link.'],
    ['blocked', 'You can’t add this player.'],
    ['age_pair_refused', 'You can’t add this player.'],
    ['player_not_found', 'You can’t add this player.'],
    ['something_else', 'Couldn’t open this link. Try again.'],
  ])('%s', (key, line) => {
    expect(describeRedeem(key)).toBe(line);
    expect(line.split(/\s+/).length).toBeLessThanOrEqual(10);
  });
});

describe('a code opened while signed out', () => {
  it('is kept, and taken once', async () => {
    await savePendingInviteCode(CODE);
    expect(await takePendingInviteCode()).toBe(CODE);
    expect(await takePendingInviteCode()).toBeNull();
  });

  it('nothing kept: null', async () => {
    expect(await takePendingInviteCode()).toBeNull();
  });

  it('a malformed stored value is dropped', async () => {
    await AsyncStorage.setItem('futty.pendingInviteCode', 'nope');
    expect(await takePendingInviteCode()).toBeNull();
    expect(await AsyncStorage.getItem('futty.pendingInviteCode')).toBeNull();
  });

  it('cleared (under 14): nothing left to take', async () => {
    await savePendingInviteCode(CODE);
    await clearPendingInviteCode();
    expect(await takePendingInviteCode()).toBeNull();
  });

  it('storage throwing never throws', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
    await expect(savePendingInviteCode(CODE)).resolves.toBeUndefined();
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('locked'));
    await expect(takePendingInviteCode()).resolves.toBeNull();
    jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('locked'));
    await expect(clearPendingInviteCode()).resolves.toBeUndefined();
  });
});

describe('sharing', () => {
  it('Invite to Futty: shares the message with the caller’s plain link', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRpc.mockResolvedValue({ data: CODE, error: null });
    expect(await shareFuttyInvite()).toEqual({ error: null });
    expect(mockRpc).toHaveBeenCalledWith('my_invite_link', {});
    expect(share).toHaveBeenCalledWith({ message: 'Join me on Futty to book pitches and play: https://futty.app/i/Ab3dE6gH9k' });
  });

  it('Invite to Futty: no link, nothing shared, one line', async () => {
    const share = jest.spyOn(Share, 'share');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    expect(await shareFuttyInvite()).toEqual({ error: 'Couldn’t make your invite link. Try again.' });
    expect(share).not.toHaveBeenCalled();
  });

  it('a booking: the old text plus the game link', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRpc.mockResolvedValue({ data: CODE, error: null });
    await shareBookingWithLink('b1', 'Football at Arena.');
    expect(mockRpc).toHaveBeenCalledWith('my_invite_link', { p_booking_id: 'b1' });
    expect(share).toHaveBeenCalledWith({ message: 'Football at Arena.\nhttps://futty.app/i/Ab3dE6gH9k' });
  });

  it('a booking: the link fails, the old text is shared unchanged', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    await shareBookingWithLink('b1', 'Football at Arena.');
    expect(share).toHaveBeenCalledWith({ message: 'Football at Arena.' });
  });

  it('a booking: the share sheet failing never throws', async () => {
    jest.spyOn(Share, 'share').mockRejectedValue(new Error('dismissed'));
    mockRpc.mockResolvedValue({ data: CODE, error: null });
    await expect(shareBookingWithLink('b1', 'Football at Arena.')).resolves.toBeUndefined();
  });
});

describe('after a reset', () => {
  it('the next Invite to Futty shares a new code, and the old one is refused', async () => {
    // A tiny stand-in for the server: one live code, revoked by the reset.
    let live: string | null = null;
    const revoked = new Set<string>();
    let n = 0;
    mockRpc.mockImplementation(async (fn: string, args?: { p_code?: string }) => {
      if (fn === 'my_invite_link') {
        live ??= `Code00000${n++}`;
        return { data: live, error: null };
      }
      if (fn === 'reset_invite_links') {
        if (live) revoked.add(live);
        live = null;
        return { data: 1, error: null };
      }
      if (fn === 'redeem_invite_link') {
        return { data: revoked.has(args!.p_code!) ? { error: 'link_not_found' } : { result: 'request_sent' }, error: null };
      }
      throw new Error(fn);
    });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });

    await shareFuttyInvite();
    expect(share).toHaveBeenLastCalledWith({ message: futtyInviteMessage(inviteLinkUrl('Code000000')) });
    expect(await resetInviteLinks()).toEqual({ revoked: 1 });
    await shareFuttyInvite();
    expect(share).toHaveBeenLastCalledWith({ message: futtyInviteMessage(inviteLinkUrl('Code000001')) });
    expect((await redeemInviteLink('Code000000')) as { result: string }).toMatchObject({ result: 'link_not_found' });
  });
});
