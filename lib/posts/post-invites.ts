// Inviting Futty friends to a post (Panos, 1 December; rules from Dimitris,
// 2 December; server: 20261202011053_match_post_invites.sql). Only the author
// invites; the list holds only friends who can see the post (or, for a new
// post, the audience being written); one invite per friend per post. The
// server checks every rule again.
import { t } from '@/lib/i18n';
import type { Audience } from '@/lib/posts/posts';
import { supabase } from '@/lib/supabase';

export type InviteFriend = {
  profile_id: string;
  name: string;
  avatar_style: string | null;
  avatar_kit_colour: string | null;
  avatar_number: number | null;
  avatar_illustration: string | null;
  avatar_player?: unknown;
  level: number | null;
  invited: boolean;
};

/** A post (its id), or a new post not yet posted (its audience). */
export type InviteTarget = { postId: string } | { audience: Audience };

export async function fetchInviteFriends(target: InviteTarget): Promise<{ friends: InviteFriend[] } | { error: string }> {
  const { data, error } = await supabase.rpc('post_invite_friends', {
    p_post_id: 'postId' in target ? target.postId : null,
    p_audience: 'audience' in target ? target.audience : null,
  });
  if (error) return { error: error.message };
  return {
    friends: ((data as InviteFriend[] | null) ?? []).map((f) => ({
      ...f,
      level: f.level == null ? null : Number(f.level),
    })),
  };
}

/** One invite. Already invited is done too: the row shows Invited. */
export async function inviteToPost(postId: string, profileId: string): Promise<{ error: string | null }> {
  try {
    const { error } = await supabase.rpc('invite_to_post', { p_post_id: postId, p_profile_id: profileId });
    if (error && error.message !== 'already_invited') return { error: error.message };
    return { error: null };
  } catch {
    return { error: 'network' };
  }
}

/** A new post's picked friends, once it's posted. One refused (say, the
 *  audience changed after picking) never stops the others. */
export async function sendPostInvites(postId: string, profileIds: string[]): Promise<{ sent: number }> {
  let sent = 0;
  for (const id of profileIds) {
    const { error } = await inviteToPost(postId, id);
    if (!error) sent += 1;
  }
  return { sent };
}

/** The server's refusal codes and their lines (community.invite.errors.*). */
const MESSAGES: Record<string, string> = {
  not_friends: 'notFriends',
  player_not_available: 'playerNotAvailable',
  cant_see_post: 'cantSeePost',
  not_author: 'notAuthor',
  post_not_found: 'postNotFound',
};

export function postInviteErrorMessage(code: string): string {
  const line = Object.prototype.hasOwnProperty.call(MESSAGES, code) ? MESSAGES[code] : 'failed';
  return t(`community.invite.errors.${line}`);
}
