// S20A (c): futty.app/i invite links (spec 13 "Player invites", the
// futty.app/i line; supabase/migrations/20261129130000_match_s20a_invite_links.sql).
// Opening a link sends a friend request to its owner; a game it carries
// appears only after the owner accepts. The server makes, resets and
// redeems the links and decides every rule; the app builds the URL and the
// share messages, keeps a code opened while signed out, and says each
// result in one line.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Share } from 'react-native';

import { supabase } from '@/lib/supabase';

/** A link code: 10 base62 characters (my_invite_link). */
export const CODE_PATTERN = /^[0-9A-Za-z]{10}$/;

const PENDING_KEY = 'futty.pendingInviteCode';

export function inviteLinkUrl(code: string): string {
  return `https://futty.app/i/${code}`;
}

/** Invite to Futty (Contacts). */
export function futtyInviteMessage(url: string): string {
  return `Join me on Futty to book pitches and play: ${url}`;
}

/** A booking's Share: its usual text, then the game link. */
export function withGameLink(text: string, url: string): string {
  return `${text}\n${url}`;
}

/** The caller's link: the game link for bookingId when he can invite players
 *  to it now, otherwise his plain link (the server decides). */
export async function myInviteLink(bookingId?: string): Promise<{ code: string } | { error: string }> {
  const { data, error } = await supabase.rpc('my_invite_link', bookingId ? { p_booking_id: bookingId } : {});
  if (error) return { error: error.message };
  if (typeof data !== 'string' || !data) return { error: 'no_code' };
  return { code: data };
}

/** Account → Reset invite link: every old link stops working. */
export async function resetInviteLinks(): Promise<{ revoked: number } | { error: string }> {
  const { data, error } = await supabase.rpc('reset_invite_links');
  if (error) return { error: error.message };
  return { revoked: typeof data === 'number' ? data : 0 };
}

/** What opening a link did. ownerId and ownerUsername come only with a
 *  result the server let through: a refusal names nobody. */
export type Redeemed = { result: string; ownerId: string | null; ownerUsername: string | null };

export async function redeemInviteLink(code: string): Promise<Redeemed | { error: string }> {
  if (!CODE_PATTERN.test(code)) return { result: 'link_not_found', ownerId: null, ownerUsername: null };
  const { data, error } = await supabase.rpc('redeem_invite_link', { p_code: code });
  if (error) return { error: error.message };
  const row = (data ?? {}) as { result?: string; error?: string; ownerId?: string; ownerUsername?: string | null };
  if (row.result) {
    return { result: row.result, ownerId: row.ownerId ?? null, ownerUsername: row.ownerUsername ?? null };
  }
  return { result: row.error ?? 'unknown', ownerId: null, ownerUsername: null };
}

const LINES: Record<string, string> = {
  request_sent: 'Friend request sent.',
  already_requested: 'Friend request already sent.',
  request_incoming: 'They already asked you. Accept in Friends.',
  already_friends: 'You’re already friends.',
  game_invite_sent: 'Game invite sent. Check your notifications.',
  already_in_booking: 'You’re already in this game.',
  already_invited: 'You’re already invited to this game.',
  player_left_game: 'You left this game.',
  link_not_found: 'This link no longer works. Ask for a new one.',
  own_link: 'This is your own invite link.',
  blocked: 'You can’t add this player.',
  age_pair_refused: 'You can’t add this player.',
  // An adult doesn't find a minor (friend_refusal): the same line as A4.
  player_not_found: 'You can’t add this player.',
};

/** One line for a result or error of redeem_invite_link. */
export function describeRedeem(key: string): string {
  return LINES[key] ?? 'Couldn’t open this link. Try again.';
}

/** Keeps a code opened while signed out, or before the date of birth is
 *  given (needs_dob), for Home to redeem once he's in. */
export async function savePendingInviteCode(code: string): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_KEY, code);
  } catch {
    // Storage unavailable: the link just isn't remembered.
  }
}

/** The kept code, once: it is removed as it's read. */
export async function takePendingInviteCode(): Promise<string | null> {
  try {
    const code = await AsyncStorage.getItem(PENDING_KEY);
    if (code === null) return null;
    await AsyncStorage.removeItem(PENDING_KEY);
    return CODE_PATTERN.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Drops a kept code: the date of birth locked the account (under 14). */
export async function clearPendingInviteCode(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage unavailable: nothing to drop.
  }
}

/** Invite to Futty: shares the caller's plain link. Returns the error line
 *  when there's no link to share. */
export async function shareFuttyInvite(): Promise<{ error: string | null }> {
  const link = await myInviteLink().catch(() => ({ error: 'network' }) as const);
  if ('error' in link) return { error: 'Couldn’t make your invite link. Try again.' };
  await Share.share({ message: futtyInviteMessage(inviteLinkUrl(link.code)) }).catch(() => undefined);
  return { error: null };
}

/** A booking's Share: its text plus the caller's game link (the plain link
 *  once invites are closed). If there's no link, the text alone, as before. */
export async function shareBookingWithLink(bookingId: string, text: string): Promise<void> {
  const link = await myInviteLink(bookingId).catch(() => ({ error: 'network' }) as const);
  const message = 'code' in link ? withGameLink(text, inviteLinkUrl(link.code)) : text;
  await Share.share({ message }).catch(() => undefined);
}
