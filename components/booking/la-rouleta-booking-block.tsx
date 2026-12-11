// A La Rouleta's block on its booking page (Panos, 11 December, decisions
// 4 to 6; spec 13 "La Rouleta quick tournaments"): the teams counted ("1 of
// 4 teams"), each team with its players, the team invites (on the La
// Rouleta's own page) in place of the ordinary invites, and for each team's
// captain "Find players" for his team's missing places (a public post only
// Premium players can join). Every count is the server's (la_rouleta_detail).
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { LaRouletaTeamCards, type TeamCard } from '@/components/booking/la-rouleta/team-cards';
import { Banner, Button, ListRow, SectionHeader, StatusPill, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { LA_ROULETA_TEAMS } from '@/lib/events';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { captainedTeam } from '@/lib/la-rouleta-booking';
import { myRouletaTeam, teamsIn, type JoinDetail } from '@/lib/la-rouleta-join';

export type LaRouletaBookingBlockProps = {
  detail: JoinDetail;
  userId: string | null;
  onOpenInvites: () => void;
  onOpenTeam?: (teamId: string) => void;
  /** null when posted, or the refusal in words. */
  onFindPlayers: (teamId: string) => Promise<string | null>;
  onStopPost: (postId: string) => Promise<string | null>;
};

export function LaRouletaBookingBlock({
  detail,
  userId,
  onOpenInvites,
  onOpenTeam,
  onFindPlayers,
  onStopPost,
}: LaRouletaBookingBlockProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const mine = myRouletaTeam(detail, userId);
  const captained = captainedTeam(detail, userId);
  const live = detail.status !== 'cancelled';

  async function run(action: () => Promise<string | null>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const refusal = await action();
    sending.current = false;
    setBusy(false);
    setError(refusal);
  }

  const cards: TeamCard[] = Array.from({ length: LA_ROULETA_TEAMS }, (_, i) => i + 1).map((slot): TeamCard => {
    const team = detail.teams.find((x) => x.slot === slot);
    if (!team) return { kind: 'free', slot };
    return {
      kind: 'team',
      slot,
      teamId: team.team_id,
      name: team.name,
      captainName: team.captain_name ?? null,
      players: team.players.length,
      size: detail.format_players,
      mine: mine?.team_id === team.team_id,
      children:
        team.players.length > 0 ? (
          <View style={styles.players} testID={`booking-la-rouleta-players-${team.team_id}`}>
            {team.players.map((player) => (
              <StatusPill key={player.profile_id} label={player.name ?? t('venueToday.sheet.aPlayer')} size="sm" />
            ))}
          </View>
        ) : undefined,
    };
  });

  const post = captained?.open_post ?? null;
  const missing = captained?.missing ?? 0;

  return (
    <View style={styles.block} testID="booking-la-rouleta-block">
      <SectionHeader
        title={t('laRouleta.teams')}
        count={t('laRouleta.teamsCount', { teams: teamsIn(detail), total: LA_ROULETA_TEAMS })}
      />
      <LaRouletaTeamCards cards={cards} onOpenTeam={onOpenTeam} testIDPrefix="booking-la-rouleta" />

      {live ? (
        <ListRow
          variant="pill"
          testID="booking-la-rouleta-invites"
          title={t('laRouleta.teamInvites')}
          leading={{ icon: 'person.2.fill' }}
          chevron
          onPress={onOpenInvites}
        />
      ) : null}

      {live && captained && (post || missing > 0) ? (
        <View style={styles.find} testID="booking-la-rouleta-find">
          {post ? (
            <>
              <Text variant="callout" testID="booking-la-rouleta-post-open">
                {t('laRouleta.postOpen', { joined: post.joined, needed: post.players_needed })}
              </Text>
              <View style={styles.row}>
                <Button
                  testID="booking-la-rouleta-stop-post"
                  label={t('laRouleta.stopPost')}
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  onPress={() => void run(() => onStopPost(post.id))}
                />
              </View>
            </>
          ) : (
            <>
              <Text variant="callout" testID="booking-la-rouleta-missing">
                {tCount('laRouleta.missing', missing, { count: missing })}
              </Text>
              <Text variant="caption" tone="inkMuted">
                {t('laRouleta.postHint')}
              </Text>
              <View style={styles.row}>
                <Button
                  testID="booking-la-rouleta-find-players"
                  label={t('laRouleta.findPlayers')}
                  icon="magnifyingglass"
                  size="sm"
                  loading={busy}
                  onPress={() => void run(() => onFindPlayers(captained.team_id))}
                />
              </View>
            </>
          )}
          {error ? <Banner tone="danger" message={error} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.sm },
  players: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingLeft: space.xl },
  find: { gap: space.xs },
  row: { flexDirection: 'row' },
});
