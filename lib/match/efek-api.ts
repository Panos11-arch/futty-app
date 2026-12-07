// E1: the EFEK tournament's team sign-up and invites (prompt E1, decisions
// 1-12, Panos 5 and 6 December; server in
// supabase/migrations/20261206204506_match_e1_efek_signup.sql). The server
// decides every rule: who can sign up, the 11 and the 18, who is in a team,
// who is named. The app only shows what it returns and says each refusal in
// one line (lib/i18n, efek.errors).
import { Linking, Share } from 'react-native';

import { copyText } from '@/lib/clipboard';
import { t } from '@/lib/i18n';
import { inviteLinkUrl } from '@/lib/invite-links';
import { supabase } from '@/lib/supabase';

/** A team signed up, as everyone signed in sees it (decision 11). */
export type EfekTeamRow = {
  id: string;
  name: string;
  kitColour: string;
  /** As get_public_profile names the captain; null: nobody (a block, a hidden minor). */
  captainName: string | null;
  accepted: number;
  waiting: number;
  minPlayers: number;
  maxPlayers: number;
  complete: boolean;
};

/** The running EFEK tournament's card and its teams. */
export type EfekTournament = {
  id: string;
  name: string;
  status: string;
  /** No dates yet: "Coming soon". */
  comingSoon: boolean;
  /** The status is registration: Sign up your team. */
  signUpOpen: boolean;
  minPlayers: number;
  maxPlayers: number;
  /** The team I'm in, or null. */
  myTeamId: string | null;
  teams: EfekTeamRow[];
};

export type EfekPlayer = { id: string; name: string | null; isCaptain: boolean; isMe: boolean };

/** The team page (decision 10), for its captain and players. */
export type EfekTeamPage = {
  team: { id: string; name: string; kitColour: string | null };
  tournament: { id: string; name: string; comingSoon: boolean };
  isCaptain: boolean;
  players: EfekPlayer[];
  accepted: number;
  waiting: number;
  minPlayers: number;
  maxPlayers: number;
  complete: boolean;
};

export type EfekFriendState = 'invite' | 'invited' | 'in_team';
export type EfekFriend = { id: string; name: string; username: string | null; state: EfekFriendState };

type Result<T> = T | { error: string };

async function call<T>(fn: string, args: Record<string, unknown>, shape: (data: unknown) => T): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { error: error.message };
    return shape(data);
  } catch {
    return { error: 'network' };
  }
}

/** The card and Teams signed up; null when no EFEK tournament is running. */
export function loadEfekTournament(): Promise<Result<EfekTournament | null>> {
  return call('efek_tournament', {}, (data) => (data ? (data as EfekTournament) : null));
}

/** Decision 2: a new team, its captain the caller. Returns the team's id. */
export function signUpEfekTeam(tournamentId: string, name: string): Promise<Result<{ teamId: string }>> {
  return call('efek_sign_up', { p_tournament_id: tournamentId, p_team_name: name.trim() }, (data) => ({
    teamId: String(data),
  }));
}

export function loadEfekTeam(teamId: string): Promise<Result<EfekTeamPage>> {
  return call('efek_my_team', { p_team_id: teamId }, (data) => data as EfekTeamPage);
}

/** Decision 5: the captain's friends, each Invite, Invited or In a team. */
export function loadEfekFriends(teamId: string): Promise<Result<EfekFriend[]>> {
  return call('efek_invite_friends', { p_team_id: teamId }, (data) => (Array.isArray(data) ? (data as EfekFriend[]) : []));
}

/** Decision 7: the captain's team link (futty.app/i). */
export function efekTeamLink(teamId: string): Promise<Result<{ url: string }>> {
  return call('my_team_invite_link', { p_team_id: teamId }, (data) => ({ url: inviteLinkUrl(String(data)) }));
}

/** Decision 7 (b), and Resend on a decline (decision 9): the existing team invite. */
export function inviteToEfekTeam(teamId: string, profileId: string): Promise<Result<{ ok: true }>> {
  return call('invite_team_member', { p_team_id: teamId, p_profile_id: profileId }, () => ({ ok: true as const }));
}

/** Decision 8: the captain removes a player. */
export function removeEfekPlayer(teamId: string, profileId: string): Promise<Result<{ ok: true }>> {
  return call('remove_team_member', { p_team_id: teamId, p_profile_id: profileId }, () => ({ ok: true as const }));
}

/** Decision 8: a player leaves. */
export function leaveEfekTeam(teamId: string): Promise<Result<{ ok: true }>> {
  return call('leave_team', { p_team_id: teamId }, () => ({ ok: true as const }));
}

const ERRORS = new Set([
  'already_in_efek_team',
  'team_full',
  'team_name_taken',
  'name_required',
  'registration_closed',
  'not_found',
  'not_captain',
  'already_invited',
  'already_on_team',
  'blocked',
  'age_pair_refused',
  'player_not_found',
  'captain_must_pass',
  'network',
]);

/** One line for a server refusal (spec 15: what happened, what to do). */
export function describeEfekError(code: string): string {
  return t(`efek.errors.${ERRORS.has(code) ? code : 'generic'}`);
}

/** The team page's route. */
export function efekTeamHref(teamId: string) {
  return { pathname: '/leagues/efek/[teamId]' as const, params: { teamId } };
}

/** The Invite players screen's route. */
export function efekInviteHref(teamId: string) {
  return { pathname: '/leagues/efek/invite' as const, params: { teamId } };
}

/** Places still open for an invite: players and open invites count (decision 6). */
export function invitesLeft(counts: Pick<EfekTeamPage, 'accepted' | 'waiting' | 'maxPlayers'>): number {
  return Math.max(0, counts.maxPlayers - counts.accepted - counts.waiting);
}

/** How many more players the team needs to take part (decision 10). */
export function moreToReach(counts: Pick<EfekTeamPage, 'accepted' | 'minPlayers'>): number {
  return Math.max(0, counts.minPlayers - counts.accepted);
}

/** The progress bar's share, 0 to 1. */
export function acceptedShare(counts: Pick<EfekTeamPage, 'accepted' | 'maxPlayers'>): number {
  return counts.maxPlayers > 0 ? Math.min(1, counts.accepted / counts.maxPlayers) : 0;
}

export type ShareTarget = 'copy' | 'instagram' | 'whatsapp' | 'messages' | 'more';

/** The message shared with the link. */
export function efekShareMessage(teamName: string, url: string): string {
  return t('efek.shareMessage', { team: teamName, url });
}

/**
 * Decision 7: the same link and share sheet as every Futty invite. Copy puts
 * the link on the clipboard; WhatsApp and Messages open with the message
 * written; Instagram has no way to take a message, so the link is copied and
 * Instagram opens (my call); More is the phone's share sheet. When an app
 * won't open, the share sheet opens instead.
 */
export async function shareEfekLink(target: ShareTarget, teamName: string, url: string): Promise<void> {
  const message = efekShareMessage(teamName, url);
  const sheet = () => Share.share({ message }).then(() => undefined).catch(() => undefined);
  const open = (to: string) => Linking.openURL(to).catch(sheet);
  switch (target) {
    case 'copy':
      copyText(url);
      return;
    case 'whatsapp':
      return open(`whatsapp://send?text=${encodeURIComponent(message)}`);
    case 'messages':
      return open(`sms:?&body=${encodeURIComponent(message)}`);
    case 'instagram':
      copyText(url);
      return open('instagram://app');
    case 'more':
      return sheet();
  }
}
