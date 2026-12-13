import type { PostgrestError } from '@supabase/supabase-js';

import { noticePhoneRequired } from '@/lib/account-phone';
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/i18n/format';

/** Team and booking invites (supabase/migrations/*_pay_guards_invites.sql).
 *  Each one arrives as a team_invite / booking_invite notification whose
 *  data.inviteId points here; only the invited player can answer it. */
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired' | 'lapsed';

/** S20A (b): a game invite can say how the player pays. Cash is only for a
 *  whole pitch in Pay for myself (not Losers pay); card or cash, he then has
 *  15 minutes, or until kickoff if that comes first, to pay or hold (cash:
 *  the fee held by card, or Premium's card saved). No method: card. */
export async function acceptInvite(inviteId: string, method?: 'card' | 'cash') {
  const result = await supabase.rpc('accept_invite', method ? { p_invite_id: inviteId, p_method: method } : { p_invite_id: inviteId });
  // Spec 13, phone numbers: joining a game needs a mobile. The invite may be
  // a team's, so the server decides, and its refusal opens the ask.
  noticePhoneRequired(result.error?.message);
  return result;
}

/** S20A (b): the card player's one line while his spot waits for payment. */
export function payByLine(payBy: string | null): string | null {
  if (!payBy) return null;
  const time = formatDate(new Date(payBy), { hour: '2-digit', minute: '2-digit', timeZone: CYPRUS_TIME_ZONE });
  return t('bookSearch.invites.payBy', { time });
}

/** S20A (b): when my card spot lapses (null: no deadline). RLS lets a
 *  player read his own share. A failed read shows no line. */
export async function myPayBy(shareId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('booking_payment_shares').select('pay_by').eq('id', shareId).maybeSingle();
    if (error || !data) return null;
    return (data as { pay_by: string | null }).pay_by ?? null;
  } catch {
    return null;
  }
}

export async function declineInvite(inviteId: string) {
  return supabase.rpc('decline_invite', { p_invite_id: inviteId });
}

/** I1: Accept (card, cash or neither) or Decline on a game or team invite,
 *  from Notifications or the pop-up. Returns its one error line, or null.
 *  I1 decision 8: declining tells whoever sent it (the server does). */
export async function answerInvite(
  inviteId: string,
  choice: 'accept' | 'decline',
  method?: 'card' | 'cash',
): Promise<{ error: string | null }> {
  try {
    const { error } =
      choice === 'decline' ? await declineInvite(inviteId) : method ? await acceptInvite(inviteId, method) : await acceptInvite(inviteId);
    return { error: error ? describeInviteError(error) : null };
  } catch {
    return { error: t('bookSearch.invites.answerFailed') };
  }
}

/** I1: who sent an invite, or who owns a link, as get_public_profile names
 *  them (a hidden minor: first name only; blocked: nobody, all null). */
export type InvitePerson = { id: string | null; firstName: string | null; username: string | null };

/** I1: a game's card. day is the Cyprus "YYYY-MM-DD", startTime "HH:MM";
 *  shareCents is what accepting costs by card, priced by the server (0:
 *  nothing to pay). */
export type InviteGame = {
  bookingId: string;
  day: string;
  startTime: string;
  venueName: string | null;
  format: string;
  shareCents: number;
  cashOk: boolean;
};

export type WaitingInvite =
  | { inviteId: string; kind: 'booking'; from: InvitePerson; game: InviteGame }
  | { inviteId: string; kind: 'team'; from: InvitePerson; team: InviteTeam };

/** A team's card. tournamentName: an EFEK team's tournament (E1), else null. */
export type InviteTeam = { id: string; name: string; tournamentName?: string | null };

/** I1: the pending game and team invites waiting for me, in the server's
 *  order (games by kickoff, then teams oldest first). */
export async function myWaitingInvites(): Promise<WaitingInvite[] | { error: string }> {
  try {
    const { data, error } = await supabase.rpc('my_waiting_invites');
    if (error) return { error: error.message };
    return Array.isArray(data) ? (data as WaitingInvite[]) : [];
  } catch {
    return { error: 'network' };
  }
}

/** Current status of each invite, keyed by id (RLS returns only your own). */
export async function inviteStatuses(inviteIds: string[]) {
  if (inviteIds.length === 0) return new Map<string, InviteStatus>();
  const { data } = await supabase.from('invites').select('id, status').in('id', inviteIds);
  return new Map((data ?? []).map((row) => [row.id as string, row.status as InviteStatus]));
}

export function describeInviteError(error: PostgrestError) {
  switch (error.message) {
    case 'phone_required':
      return t('accountPhone.ask');
    case 'not_captain':
      return t('bookSearch.inviteErrors.not_captain');
    case 'already_on_team':
      return t('bookSearch.inviteErrors.already_on_team');
    case 'already_invited':
      return t('bookSearch.inviteErrors.already_invited');
    case 'team_full':
      return t('bookSearch.inviteErrors.team_full');
    case 'player_not_found':
      return t('bookSearch.inviteErrors.player_not_found');
    case 'not_your_invite':
      return t('bookSearch.inviteErrors.not_your_invite');
    case 'invite_not_pending':
      return t('bookSearch.inviteErrors.invite_not_pending');
    case 'booking_cancelled':
      return t('bookSearch.inviteErrors.booking_cancelled');
    case 'slot_in_past':
      return t('bookSearch.inviteErrors.slot_in_past');
    case 'venue_not_live':
      return t('bookSearch.squadErrors.venue_not_live');
    // S20A: team invites refused for a block, an adult-minor pair (A4) or a deleted team.
    case 'blocked':
    case 'age_pair_refused':
      return t('bookSearch.inviteErrors.blocked');
    case 'team_deleted':
      return t('bookSearch.inviteErrors.team_deleted');
    // E1 decision 5: one EFEK team per player.
    case 'already_in_efek_team':
      return t('efek.errors.already_in_efek_team');
    // Premium to play (Panos, 7 December): a team in a league or tournament
    // takes only players with Premium (the screens add Go Premium).
    case 'premium_required_to_join_team':
      return t('premiumToPlay.inviteNeedsPremium');
    // S20A (b): player invites close when the side is full or at kickoff.
    case 'booking_full':
      return t('bookSearch.inviteErrors.booking_full');
    case 'invite_expired':
      return t('bookSearch.inviteErrors.invite_expired');
    case 'cash_whole_pitch_only':
      return t('bookSearch.inviteErrors.cash_whole_pitch_only');
    // Accepting: a debtor is refused whichever way he pays (refuse_debtor_share
    // on a new share, the revive of a lapsed share, and the cash step), so this
    // line doesn't offer card.
    case 'player_in_debt':
      // The same words as La Rouleta's (laRouleta.errors.player_in_debt).
      return t('laRouleta.errors.player_in_debt');
    default:
      return error.message;
  }
}
