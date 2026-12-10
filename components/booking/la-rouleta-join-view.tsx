// Joining a public La Rouleta (moved from Dimitris to Anghelo, 10 December;
// spec 13 "La Rouleta quick tournaments"), opened from "Join an event". The
// facts (day, time, format, venue, teams, when sign-ups close), the teams
// already in, the money (the per-player amount and the team's price from the
// server, and the captain's line P4a uses) and one action:
// - a captain of a Futty team that isn't in: Join with my team (his team
//   picked first when he captains several);
// - a member of a team that's in: Join my team's spot;
// - someone already in: View booking.
// A Basic player gets the server's premium_required and Go Premium; every
// other refusal shows with laRouletaErrorLine. Futty Redesign 2 (R5 rules):
// one night hero, facts as grey pills (one fact each), the one main action
// pinned at the bottom.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  ListRow,
  SectionHeader,
  SkeletonBlock,
  StatusPill,
  StickyActionBar,
  Text,
} from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { LA_ROULETA_TEAMS } from '@/lib/events';
import type { LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { captainLine, laRouletaErrorLine, perPlayerHint, PREMIUM_REQUIRED, timeRangeLabel } from '@/lib/la-rouleta';
import { perPlayerCents, quoteNeedsPremium, teamsIn, type JoinPage, type JoinRole } from '@/lib/la-rouleta-join';
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { formatEuros } from '@/lib/money/format';

/** What the caller asked for: his team into a free slot, or himself into his team. */
export type JoinChoice = { kind: 'team' | 'player'; teamId: string };

/** What a join led to: null when joined and the card is being saved, or the refusal. */
export type JoinRefusal = { message: string; code?: string } | null;

export type LaRouletaJoinViewProps = {
  state: LoadState<JoinPage>;
  /** Null while the caller's teams load. */
  role: JoinRole | null;
  onRetry: () => void;
  onJoin: (choice: JoinChoice) => Promise<JoinRefusal>;
  onGoPremium: () => void;
  onViewBooking: () => void;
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

export function LaRouletaJoinView({ state, role, onRetry, onJoin, onGoPremium, onViewBooking }: LaRouletaJoinViewProps) {
  const { t } = useTranslation();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<JoinRefusal>(null);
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
      <EmptyState icon="exclamationmark.circle.fill" message={state.message} action={{ label: t('laRouleta.retry'), onPress: onRetry }} />
    );
  }

  const page = state.data;
  const { detail } = page;
  const each = perPlayerCents(page);
  const premiumNeeded = quoteNeedsPremium(page) || refusal?.code === PREMIUM_REQUIRED;
  const captainTeams = role?.kind === 'captain' ? role.teams : [];
  const pickedTeam = captainTeams.find((team) => team.id === teamId) ?? (captainTeams.length === 1 ? captainTeams[0] : null);

  const facts = [
    dayLabel(detail.day),
    timeRangeLabel(detail),
    gameFormatLabel(detail.format),
    detail.venue_name,
    t('leagues.events.laRouletaTeams', { teams: teamsIn(detail) }),
    t('laRouleta.signupsClose', { when: instantLabel(detail.signups_close_at) }),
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

  let action: { label: string; testID: string; choice: JoinChoice | null } | null = null;
  if (role?.kind === 'member') {
    action = { label: t('laRouleta.join.mySpot'), testID: 'la-rouleta-join-player', choice: { kind: 'player', teamId: role.teamId } };
  } else if (role?.kind === 'captain') {
    action = {
      label: t('laRouleta.join.withTeam'),
      testID: 'la-rouleta-join-team',
      choice: pickedTeam ? { kind: 'team', teamId: pickedTeam.id } : null,
    };
  }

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

        {premiumNeeded ? (
          <View testID="la-rouleta-join-premium">
            <Banner
              tone="warning"
              message={laRouletaErrorLine(PREMIUM_REQUIRED)}
              action={{ label: t('laRouleta.goPremium'), onPress: onGoPremium }}
            />
          </View>
        ) : null}

        <SectionHeader title={t('laRouleta.teams')} />
        <Card>
          {Array.from({ length: LA_ROULETA_TEAMS }, (_, i) => i + 1).map((slot) => {
            const team = detail.teams.find((x) => x.slot === slot);
            return (
              <ListRow
                key={slot}
                testID={team ? `la-rouleta-join-team-${team.team_id}` : undefined}
                title={t('laRouleta.slot', { number: slot })}
                subtitle={team?.name ?? t('laRouleta.openSlot')}
                leading={{ icon: team ? 'person.2.fill' : 'plus' }}
              />
            );
          })}
        </Card>

        <SectionHeader title={t('laRouleta.price')} />
        <Card>
          {each !== null ? (
            <Text variant="title" testID="la-rouleta-join-per-player">
              {t('ui.perPlayer', { price: formatEuros(each) })}
            </Text>
          ) : null}
          <Text variant="caption" tone="inkMuted">
            {perPlayerHint(detail)}
          </Text>
          <Text variant="body">{captainLine(detail)}</Text>
          <Text variant="caption" tone="inkMuted">
            {t('laRouleta.holdLine')}
          </Text>
        </Card>

        {role?.kind === 'captain' && captainTeams.length > 1 ? (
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

        {role?.kind === 'none' ? <Banner tone="info" message={t('laRouleta.noTeams')} /> : null}
        {role?.kind === 'in' ? (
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

      {action ? (
        <StickyActionBar
          actionLabel={action.label}
          onPress={() => {
            if (action?.choice) void join(action.choice);
          }}
          loading={busy}
          disabled={!action.choice || premiumNeeded}
          actionTestID={action.testID}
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
