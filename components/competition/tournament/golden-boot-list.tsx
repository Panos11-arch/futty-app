// The Golden Boot's scorers (Panos, 11 December; brief from the «Βραβεία &
// Γλώσσα» page): the top of get_competition_awards' goldenBoot.list, ranked as
// the server ranks them (goals, then fewer matches, then more assists; level
// players share a rank). A player without Premium at the finish is dimmed
// with a lock and «Χωρίς Premium»; the winner (or winners) sits on the
// Leagues colour with «Κερδίζει»; the others show the Premium pill. When the
// top scorer had no Premium, a note under the list says the award moved on.
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { FeaturePill, TintCircle } from '@/components/home/tint-circle';
import { GOLDEN_BOOT_ICON, PremiumMark } from '@/components/competition/tournament/awards-tab';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { FEATURE_LOOK } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { isBootWinner, skippedTopScorers } from '@/lib/match/awards';
import { competitionPlayerLook, type GoldenBoot } from '@/lib/match/competition-api';
import { useCompetitionAwards } from '@/lib/match/use-competition';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';

type Row = GoldenBoot['list'][number];

function ScorerRow({ row, winner }: { row: Row; winner: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const openPlayer = useOpenPlayer();
  const look = FEATURE_LOOK.leagues;
  const values = { rank: row.rank, name: row.name, team: row.teamName ?? '' };
  const label = winner
    ? tCount('leagues.awards.scorerRowWinner', row.goals, values)
    : row.eligible
      ? tCount('leagues.awards.scorerRow', row.goals, values)
      : tCount('leagues.awards.scorerRowSkipped', row.goals, values);
  return (
    <Card
      testID={`golden-boot-row-${row.profileId}`}
      onPress={() => openPlayer(row.profileId)}
      accessibilityLabel={label}
      style={[
        styles.row,
        winner && { backgroundColor: colors[look.soft], borderColor: colors[look.line] },
        !row.eligible && styles.dimmed,
      ]}>
      <View style={[styles.rowInner, large && styles.rowLarge]}>
        <View style={styles.who}>
          <Text variant="headline" tabular tone="muted" style={styles.rank}>
            {row.rank}
          </Text>
          <Avatar name={row.name} kit={competitionPlayerLook(row)} size={40} />
          <View style={styles.flex}>
            <Text variant="headline">{row.name}</Text>
            {/* The team, then the row's mark on the same line (the design). */}
            <View style={styles.teamLine}>
              {row.teamName ? (
                <Text variant="callout" tone="muted">
                  {row.teamName}
                </Text>
              ) : null}
              {winner ? (
                <FeaturePill label={t('leagues.awards.wins')} feature="leagues" testID={`golden-boot-wins-${row.profileId}`} />
              ) : (
                <PremiumMark eligible={row.eligible} testID={`golden-boot-premium-${row.profileId}`} />
              )}
            </View>
          </View>
        </View>
        <View style={[styles.goals, large && styles.goalsLarge]}>
          {/* The number alone, as the design; the row's spoken label says "goals". */}
          <Text variant="number" tabular style={winner ? { color: colors[look.ink] } : undefined}>
            {row.goals}
          </Text>
        </View>
      </View>
    </Card>
  );
}

export function GoldenBootList({ tournamentId }: { tournamentId: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = FEATURE_LOOK.leagues;
  const { t } = useTranslation();
  const awards = useCompetitionAwards(tournamentId, null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await awards.reload();
    setRefreshing(false);
  };
  const boot = awards.status === 'ready' ? (awards.awards?.goldenBoot ?? null) : null;
  const skipped = skippedTopScorers(boot);

  return (
    <ScrollView
      testID="golden-boot-list"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <View style={styles.headerRow} testID="golden-boot-header">
        <View style={[styles.bootCircle, { backgroundColor: colors[look.soft], borderColor: colors[look.line] }]}>
          <TintCircle icon={GOLDEN_BOOT_ICON} tone="leagues" />
        </View>
        <View style={styles.flex}>
          <Text variant="title" accessibilityRole="header">
            {t('leagues.awards.scorersTitle')}
          </Text>
          <Text variant="callout" tone="muted">
            {t('leagues.awards.scorersRule')}
          </Text>
        </View>
      </View>
      {awards.status === 'loading' ? (
        <Card testID="golden-boot-loading">
          <SkeletonText lines={4} />
        </Card>
      ) : awards.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('leagues.overview.awardsFailed')}
          action={{ label: t('ui.tryAgain'), onPress: () => void awards.reload() }}
        />
      ) : !boot || boot.list.length === 0 ? (
        <Text variant="callout" tone="muted" testID="golden-boot-empty">
          {t('leagues.awards.noScorers')}
        </Text>
      ) : (
        <>
          {boot.list.map((row) => (
            <ScorerRow key={row.profileId} row={row} winner={isBootWinner(boot, row.profileId)} />
          ))}
          {skipped.length > 0 ? (
            <Card testID="golden-boot-skipped-note" style={styles.note}>
              <IconSymbol name="lock.fill" size={ICON.small} color={colors.muted} />
              <View style={styles.flex}>
                {skipped.map((row) => (
                  <Text key={row.profileId} variant="callout" tone="muted">
                    {t('leagues.awards.skippedTop', { name: row.name })}
                  </Text>
                ))}
                <Text variant="callout" tone="muted">
                  {t('leagues.awards.skippedNext')}
                </Text>
              </View>
            </Card>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 3 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.sm },
  // The boot circle carries the Leagues Line as a ring around TintCircle.
  bootCircle: { borderRadius: radius.pill, borderWidth: 1, padding: space.xs },
  // Rounded cards, as the design shows (not full pills).
  row: { borderRadius: radius.card, paddingVertical: space.md, paddingHorizontal: space.lg },
  teamLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowLarge: { flexDirection: 'column', alignItems: 'stretch' },
  // A skipped player stays readable: dimmed, never hidden (Panos, 11 December).
  dimmed: { opacity: 0.6 },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 },
  rank: { minWidth: space.xl },
  flex: { flex: 1, gap: space.xs },
  goals: { alignItems: 'flex-end' },
  goalsLarge: { alignItems: 'flex-start' },
  note: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
}));
