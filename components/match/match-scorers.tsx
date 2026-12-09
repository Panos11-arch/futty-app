// Scorers and assists on the match page (match-record.md 4.6, 5.3; S13B).
// Everyone who can see the page sees each side's scorers with their goals
// and assisters with their assists. Captains log and correct them on the
// after-game screens, not here. A name opens the player's profile.
// R4c: each scorer and assister is a pill row with the player's circle in
// front and the count in a small night pill at the end.
import { StyleSheet, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { TeamNameLink } from '@/components/match/name-links';
import { PlayerPillRow } from '@/components/match/page-section';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { playerName, sideOf, sideTallies, type MatchPage, type RosterPlayer, type Tallied } from '@/lib/match/page';
import type { Side } from '@/lib/match/types';
import type { Loadable } from '@/lib/match/use-match-result';

export type RosterState = Loadable<{ roster: RosterPlayer[] }>;

export function MatchScorers({ page }: { page: MatchPage }) {
  const { t } = useTranslation();
  const sides = (['a', 'b'] as Side[]).map((side) => ({ side, ...sideTallies(page, side) }));
  if (sides.every((one) => one.goals.length === 0)) {
    return (
      <Text variant="callout" tone="inkMuted" testID="scorers">
        {t('match.scorers.none')}
      </Text>
    );
  }
  return (
    <View style={styles.wrap} testID="scorers">
      {sides.map(({ side, goals, assists }) =>
        goals.length === 0 ? null : (
          <View key={side} style={styles.side} testID={`scorers-${side}`}>
            {/* S22: a team's name opens its page; Bibs / Non-bibs have no team. */}
            <TeamNameLink
              teamId={sideOf(page, side).teamId}
              name={sideOf(page, side).label}
              variant="headline"
              numberOfLines={0}
              testID={`scorers-team-${side}`}
            />
            {goals.map((row) => (
              <Row key={`g-${row.key}`} row={row} testID={`scorer-${row.key}`} />
            ))}
            {assists.length > 0 ? (
              <Text variant="caption" tone="inkMuted">
                {t('match.assists')}
              </Text>
            ) : null}
            {assists.map((row) => (
              <Row key={`a-${row.key}`} row={row} testID={`assister-${row.key}`} />
            ))}
          </View>
        )
      )}
    </View>
  );
}

function Row({ row, testID }: { row: Tallied; testID: string }) {
  const openPlayer = useOpenPlayer();
  const countStyles = useCountStyles();
  const { colors } = useTheme();
  const name = playerName(row.player);
  const profileId = row.player?.profileId ?? null;
  const count = (
    <View style={countStyles.count}>
      <Text variant="headline" tone="onNight" tabular>
        {String(row.count)}
      </Text>
    </View>
  );
  return (
    <PlayerPillRow
      name={name}
      trailing={count}
      // An own goal has no player: a ball in the circle instead of initials.
      circle={
        row.player ? undefined : (
          <View style={countStyles.ball}>
            <IconSymbol name="soccerball" size={ICON.regular} color={colors.ink} />
          </View>
        )
      }
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={`${name}, ${row.count}`}
      {...(profileId ? { onPress: () => openPlayer(profileId) } : null)}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg },
  side: { gap: space.xs },
});

const useCountStyles = makeStyles(({ colors }) => ({
  count: {
    minWidth: space.xxl,
    alignItems: 'center',
    paddingHorizontal: space.sm,
    paddingVertical: space.xs / 2,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
  ball: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
}));
