// Joining a La Rouleta (moved from Dimitris to Anghelo, 10 December; spec 13
// "La Rouleta quick tournaments"; redesigned by Panos, 11 December), opened
// from "Join an event", a team's public post or the booking page's team
// invites. One night hero, the facts as grey pills, the price as one line
// with its details behind "How it works", and the 4 teams as cards (name,
// captain, players x/5) with the action on its own card:
// - a member of a team that's in: Join on his team's card;
// - anyone not in, on a team with an open post: Join on that team's card
//   (Premium players only: the server checks, a Basic player gets Go Premium);
// - a captain of a Futty team that isn't in: Join with your team on the
//   first free place (his team picked first when he captains several);
// - someone already in: his team's card says so, and View booking.
// The booker invites teams here while places are free. Every refusal shows
// with laRouletaErrorLine.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { LaRouletaPremiumBanner } from '@/components/booking/la-rouleta/premium-banner';
import { LaRouletaPriceLine } from '@/components/booking/la-rouleta/price-line';
import { LaRouletaTeamCards, type TeamCard, type TeamCardAction } from '@/components/booking/la-rouleta/team-cards';
import { LaRouletaTeamInviteSheet } from '@/components/booking/la-rouleta/team-invite-sheet';
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  SectionHeader,
  SkeletonBlock,
  StatusPill,
  Text,
} from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import type { TeamResult } from '@/lib/booking-opposition';
import type { LoadState } from '@/lib/booking-search';
import { LA_ROULETA_TEAMS } from '@/lib/events';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { captainLine, holdLine, laRouletaErrorLine, perPlayerHint, PREMIUM_REQUIRED, timeRangeLabel } from '@/lib/la-rouleta';
import {
  canInviteTeams,
  myRouletaTeam,
  perPlayerCents,
  quoteNeedsPremium,
  teamsIn,
  type JoinPage,
  type JoinRole,
} from '@/lib/la-rouleta-join';
import { formatEuros } from '@/lib/money/format';
import { premiumStoreAvailable } from '@/lib/premium';

/** What the caller asked for: his team into a free place, himself into his
 *  team, or himself into a team through its open post. */
export type JoinChoice =
  | { kind: 'team' | 'player'; teamId: string }
  | { kind: 'post'; teamId: string; postId: string };

/** What a join led to: null when joined and the card is being saved, or the refusal. */
export type JoinRefusal = { message: string; code?: string } | null;

export type LaRouletaJoinViewProps = {
  state: LoadState<JoinPage>;
  /** Null while the caller's teams load. */
  role: JoinRole | null;
  userId: string | null;
  onRetry: () => void;
  onJoin: (choice: JoinChoice) => Promise<JoinRefusal>;
  onGoPremium: () => void;
  onViewBooking: () => void;
  onOpenTeam?: (teamId: string) => void;
  /** The booker's invites: null when sent, or the refusal in words. */
  onInviteTeams?: (teamIds: string[]) => Promise<string | null>;
  searchTeams?: (query: string) => Promise<TeamResult[]>;
  /** Premium can be bought here (iOS); on Android not yet, so no Go Premium
   *  (retest 14 December). Defaults to the phone's platform. */
  premiumOnSale?: boolean;
};

/** "Sat 19 Dec" for a Cyprus day, in the app's language. */
function dayLabel(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}

/** "Fri 18 Dec, 18:00": an instant in Cyprus time. */
function instantLabel(iso: string): string {
  return formatDate(new Date(iso), {
    timeZone: CYPRUS_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

export function LaRouletaJoinView({
  state,
  role,
  userId,
  onRetry,
  onJoin,
  onGoPremium,
  onViewBooking,
  onOpenTeam,
  onInviteTeams,
  searchTeams,
  premiumOnSale = premiumStoreAvailable(),
}: LaRouletaJoinViewProps) {
  const { t } = useTranslation();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<JoinRefusal>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invited, setInvited] = useState<TeamResult[]>([]);
  const [inviteError, setInviteError] = useState<string | null>(null);
  // Guards a double tap before the first one has re-rendered.
  const sending = useRef(false);

  if (state.status === 'loading' || (state.status === 'ready' && role === null)) {
    return (
      <View style={styles.content} testID="la-rouleta-join-loading">
        <SkeletonBlock width="100%" height={120} />
        <SkeletonBlock width="100%" height={200} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <EmptyState icon="exclamationmark.circle.fill" message={state.message} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
    );
  }

  const page = state.data;
  const { detail } = page;
  const each = perPlayerCents(page);
  const premiumNeeded = quoteNeedsPremium(page) || refusal?.code === PREMIUM_REQUIRED;
  const open = detail.status !== 'cancelled';
  const mine = myRouletaTeam(detail, userId);
  const captainTeams = role?.kind === 'captain' ? role.teams : [];
  const pickedTeam = captainTeams.find((team) => team.id === teamId) ?? (captainTeams.length === 1 ? captainTeams[0] : null);

  const facts = [
    dayLabel(detail.day),
    timeRangeLabel(detail),
    gameFormatLabel(detail.format),
    detail.venue_name,
    t('laRouleta.signupsClose', { when: instantLabel(detail.signups_close_at) }),
  ];

  const details = [
    perPlayerHint(detail),
    captainLine(detail),
    // A bare refusal has no sign-up hours: the line is left out.
    ...(page.quote && 'signup_close_hours' in page.quote && page.quote.signup_close_hours
      ? [t('laRouleta.deadline', { hours: page.quote.signup_close_hours })]
      : []),
    holdLine(),
  ];

  async function join(choice: JoinChoice) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setRefusal(null);
    const result = await onJoin(choice);
    sending.current = false;
    setBusy(false);
    setRefusal(result);
  }

  async function invite(team: TeamResult) {
    if (!onInviteTeams) return;
    setInviteError(null);
    const error = await onInviteTeams([team.id]);
    if (error) setInviteError(error);
    else setInvited((now) => (now.some((x) => x.id === team.id) ? now : [...now, team]));
  }

  const joinLabel = t('laRouleta.join.join');
  let anyAction = false;
  let freeShown = false;
  const cards: TeamCard[] = Array.from({ length: LA_ROULETA_TEAMS }, (_, i) => i + 1).map((slot): TeamCard => {
    const team = detail.teams.find((x) => x.slot === slot);
    if (!team) {
      // A captain whose team isn't in: one pill, on the first free place.
      const withTeam = detail.status === 'open' && role?.kind === 'captain' && !freeShown;
      freeShown = freeShown || withTeam;
      anyAction = anyAction || withTeam;
      return {
        kind: 'free',
        slot,
        action: withTeam
          ? {
              label: t('laRouleta.join.withTeam'),
              testID: 'la-rouleta-join-team',
              loading: busy,
              disabled: !pickedTeam || premiumNeeded,
              onPress: () => {
                if (pickedTeam) void join({ kind: 'team', teamId: pickedTeam.id });
              },
            }
          : undefined,
      };
    }
    let action: TeamCardAction | undefined;
    if (open && role?.kind === 'member' && role.teamId === team.team_id) {
      action = {
        label: joinLabel,
        testID: 'la-rouleta-join-player',
        loading: busy,
        disabled: premiumNeeded,
        onPress: () => void join({ kind: 'player', teamId: team.team_id }),
      };
    } else if (open && !mine && role?.kind !== 'member' && team.open_post && (team.missing ?? 0) > 0) {
      const postId = team.open_post.id;
      action = {
        label: joinLabel,
        testID: `la-rouleta-join-post-${team.team_id}`,
        loading: busy,
        disabled: premiumNeeded,
        onPress: () => void join({ kind: 'post', teamId: team.team_id, postId }),
      };
    }
    anyAction = anyAction || Boolean(action);
    return {
      kind: 'team',
      slot,
      teamId: team.team_id,
      name: team.name,
      captainName: team.captain_name ?? team.players.find((p) => p.profile_id === team.captain_id)?.name ?? null,
      players: team.players.length,
      size: detail.format_players,
      mine: mine?.team_id === team.team_id,
      action,
    };
  });

  const inviting = canInviteTeams(detail) && Boolean(onInviteTeams && searchTeams);

  return (
    <View style={styles.screen} testID="la-rouleta-join-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Card tone="night">
          <Text variant="title" tone="onNight" accessibilityRole="header">
            {t('laRouleta.title')}
          </Text>
          <Text variant="caption" tone="onNightMuted">
            {t('laRouleta.subtitle')}
          </Text>
        </Card>

        <View style={styles.facts}>
          {facts.map((fact, i) => (
            <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID="la-rouleta-join-fact" />
          ))}
        </View>

        <LaRouletaPriceLine
          testID="la-rouleta-join-per-player"
          line={each !== null ? t('ui.perPlayer', { price: formatEuros(each) }) : null}
          details={details}
        />

        {premiumNeeded ? (
          <View testID="la-rouleta-join-premium">
            <LaRouletaPremiumBanner
              onSale={premiumOnSale}
              onGoPremium={onGoPremium}
              soonTestID="la-rouleta-join-premium-soon"
            />
          </View>
        ) : null}

        {role?.kind === 'captain' && captainTeams.length > 1 && open ? (
          <>
            <SectionHeader title={t('laRouleta.join.pickTeam')} />
            <View style={styles.chips}>
              {captainTeams.map((team) => (
                <Chip
                  key={team.id}
                  testID={`la-rouleta-join-pick-${team.id}`}
                  label={team.name}
                  selected={team.id === pickedTeam?.id}
                  onPress={() => setTeamId(team.id)}
                />
              ))}
            </View>
          </>
        ) : null}

        <SectionHeader
          title={t('laRouleta.teams')}
          count={t('laRouleta.teamsCount', { teams: teamsIn(detail), total: LA_ROULETA_TEAMS })}
          action={
            inviting
              ? { label: t('laRouleta.inviteTeams'), onPress: () => setInviteOpen(true), testID: 'la-rouleta-join-invite' }
              : undefined
          }
        />
        <LaRouletaTeamCards cards={cards} onOpenTeam={onOpenTeam} testIDPrefix="la-rouleta-join" />

        {role?.kind === 'none' && !anyAction && !mine ? <Banner tone="info" message={t('laRouleta.noTeams')} /> : null}
        {role?.kind === 'in' || mine ? (
          <>
            <Banner tone="info" message={laRouletaErrorLine('already_in_la_rouleta')} />
            <View style={styles.row}>
              <Button
                testID="la-rouleta-join-view-booking"
                label={t('match.found.viewBooking')}
                variant="secondary"
                onPress={onViewBooking}
              />
            </View>
          </>
        ) : null}

        {refusal && refusal.code !== PREMIUM_REQUIRED ? (
          <View testID="la-rouleta-join-refusal">
            <Banner tone="danger" message={refusal.message} />
          </View>
        ) : null}
      </ScrollView>

      {inviting && searchTeams ? (
        <LaRouletaTeamInviteSheet
          visible={inviteOpen}
          onClose={() => setInviteOpen(false)}
          searchTeams={searchTeams}
          excludeIds={detail.teams.map((team) => team.team_id)}
          caption={invited.length > 0 ? t('laRouleta.invited', { names: invited.map((team) => team.name).join(', ') }) : null}
          error={inviteError}
          actionFor={(team) => {
            const done = invited.some((x) => x.id === team.id);
            return { label: t('laRouleta.invite'), disabled: done, onPress: () => void invite(team) };
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.lg, gap: space.md },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row' },
});
