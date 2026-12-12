// Player stats (Premium; SofaScore 16): chips Summary | Attack | Defence, a
// table sorted by any column (tap its heading), and a team filter. No
// position filters: positions are not recorded. The server refuses anyone
// without Premium (premium_required, profiles.is_premium); they see
// SofaScore-PRO's card instead: a faded placeholder table (no real data),
// "Rank players by any stat" and "Get Premium".
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { DropdownButton } from '@/components/competition/dropdown-button';
import { OptionSheet } from '@/components/competition/option-sheet';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import type { SeasonTeam } from '@/components/competition/matches-tab';
import { RatingBadge } from '@/components/match/rating-badge';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { competitionPlayerLook, sortPlayerStats, type PlayerStatKey, type PlayerStatRow } from '@/lib/match/competition-api';
import { useCompetitionPlayerStats } from '@/lib/match/use-competition';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';
import { formatDecimal } from '@/lib/i18n/format';

type Group = 'summary' | 'attack' | 'defence';

export type StatColumn = { key: PlayerStatKey; readonly label: string; readonly spoken: string };

/** One column; its words are read when shown (N4b-5b). */
const statColumn = (key: PlayerStatKey): StatColumn => ({
  key,
  get label() {
    return t(`leagues.playerStats.columns.${key}`);
  },
  get spoken() {
    return t(`leagues.playerStats.spoken.${key}`);
  },
});

const statGroup = (group: Group, keys: PlayerStatKey[]) => ({
  get label() {
    return t(`leagues.playerStats.groups.${group}`);
  },
  columns: keys.map(statColumn),
});

export const PLAYER_STAT_GROUPS: Record<Group, { readonly label: string; columns: StatColumn[] }> = {
  summary: statGroup('summary', ['rating', 'matches', 'goals', 'assists']),
  attack: statGroup('attack', ['goals', 'assists', 'motm']),
  defence: statGroup('defence', ['cleanSheets', 'goalsConcededPerMatch']),
};

const GROUPS: Group[] = ['summary', 'attack', 'defence'];

function cell(row: PlayerStatRow, key: PlayerStatKey): string {
  const v = row[key];
  if (v == null) return '–';
  return key === 'goalsConcededPerMatch' ? formatDecimal(Number(v), 2) : String(v);
}

/** The PRO card for anyone without Premium: no real rows are ever drawn. */
export function PremiumCard() {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View testID="competition-player-stats-premium" style={styles.content}>
      <View style={styles.faded} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={styles.fakeRow}>
            <SkeletonBlock width={space.xxl} height={space.xxl} rounded="pill" />
            <SkeletonBlock width="40%" height={space.md} />
            <SkeletonBlock width={space.xxl} height={space.lg} />
          </View>
        ))}
      </View>
      <Card>
        {/* Bug hunt 12 Dec (bug 33): the title and its button no longer touch. */}
        <View testID="competition-player-stats-premium-stack" style={styles.premiumStack}>
          <Text variant="title">{t('leagues.playerStats.premiumTitle')}</Text>
          <Button label={t('leagues.playerStats.getPremium')} onPress={() => router.push('/account/premium')} fullWidth testID="competition-get-premium" />
        </View>
      </Card>
    </View>
  );
}

export function PlayerStatsTab({ seasonId, teams }: { seasonId: string; teams: SeasonTeam[] }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  const [group, setGroup] = useState<Group>('summary');
  const [sortKey, setSortKey] = useState<PlayerStatKey>('rating');
  const [teamId, setTeamId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const stats = useCompetitionPlayerStats(seasonId, teamId);
  const columns = PLAYER_STAT_GROUPS[group].columns;
  const activeSort = columns.some((c) => c.key === sortKey) ? sortKey : columns[0].key;
  const rows = useMemo(() => (stats.status === 'ready' ? sortPlayerStats(stats.rows, activeSort) : []), [stats, activeSort]);

  if (stats.status === 'ready' && stats.premium) return <PremiumCard />;

  const refresh = async () => {
    setRefreshing(true);
    await stats.reload();
    setRefreshing(false);
  };

  const teamName = teams.find((team) => team.id === teamId)?.name ?? t('leagues.playerStats.allTeams');

  const header = (
    <View style={styles.header}>
      <View style={styles.chips}>
        {GROUPS.map((g) => (
          <Chip key={g} label={PLAYER_STAT_GROUPS[g].label} selected={group === g} onPress={() => setGroup(g)} testID={`competition-player-stats-${g}`} />
        ))}
      </View>
      <DropdownButton
        bordered
        label={teamName}
        accessibilityLabel={t('leagues.playerStats.filterByTeam', { team: teamName })}
        onPress={() => setPicking(true)}
        testID="competition-player-stats-team"
      />
      <View style={styles.headRow}>
        <Text variant="caption" tone="inkMuted" style={styles.player}>
          {t('leagues.playerStats.player')}
        </Text>
        {columns.map((c) => {
          const active = c.key === activeSort;
          return (
            <Pressable
              key={c.key}
              testID={`competition-player-stats-sort-${c.key}`}
              accessibilityRole="button"
              accessibilityLabel={t('leagues.playerStats.sortBy', { column: c.spoken })}
              accessibilityState={{ selected: active }}
              onPress={() => setSortKey(c.key)}
              style={styles.sortHead}>
              <Text variant="caption" tone={active ? 'ink' : 'inkMuted'} style={active ? styles.activeHead : undefined}>
                {active ? `${c.label} ▾` : c.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      {stats.status === 'loading' ? (
        <View testID="competition-player-stats-skeleton" style={styles.content}>
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} width="100%" height={56} />
          ))}
        </View>
      ) : stats.status === 'error' ? (
        <View style={styles.content}>
          <Banner tone="danger" message={t('leagues.playerStats.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: stats.reload }} />
        </View>
      ) : (
        <FlatList
          testID="competition-player-stats"
          data={rows}
          keyExtractor={(r) => r.profileId}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              icon="person.2.fill"
              message={t('leagues.playerStats.empty')}
              action={teamId ? { label: t('leagues.playerStats.showAllTeams'), onPress: () => setTeamId(null) } : undefined}
            />
          }
          renderItem={({ item, index }) => (
            <View style={styles.row} testID={`competition-player-stats-row-${item.profileId}`}>
              <Text variant="callout" tone="inkMuted" tabular style={styles.rank}>
                {String(index + 1)}
              </Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={t('leagues.open', { name: item.name })}
                onPress={() => openPlayer(item.profileId)}
                style={styles.player}>
                <Avatar name={item.name} kit={competitionPlayerLook(item)} size={PLAYER_CIRCLE} />
                <View style={styles.flex}>
                  <Text variant="callout">{item.name}</Text>
                  {item.teamName ? (
                    <Text variant="caption" tone="inkMuted">
                      {item.teamName}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
              {columns.map((c) =>
                c.key === 'rating' && item.rating != null ? (
                  <View key={c.key} style={styles.stat}>
                    <RatingBadge rating={item.rating} />
                  </View>
                ) : (
                  <Text
                    key={c.key}
                    variant="callout"
                    tabular
                    style={styles.stat}
                    accessibilityLabel={t('leagues.standings.cell', { column: c.spoken, value: cell(item, c.key) })}>
                    {cell(item, c.key)}
                  </Text>
                ),
              )}
            </View>
          )}
        />
      )}
      <OptionSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title={t('leagues.playerStats.team')}
        options={[{ key: 'all', label: t('leagues.playerStats.allTeams') }, ...teams.map((team) => ({ key: team.id, label: team.name }))]}
        selectedKey={teamId ?? 'all'}
        onSelect={(key) => setTeamId(key === 'all' ? null : key)}
        search
        testID="competition-player-stats-teams"
      />
    </View>
  );
}

const PLAYER_CIRCLE = space.xl + space.lg;

const useStyles = makeStyles(({ colors, type }) => ({
  screen: { flex: 1 },
  content: { padding: space.lg, paddingBottom: space.xxl * 3, gap: space.sm },
  premiumStack: { gap: space.md },
  flex: { flex: 1 },
  header: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.xl },
  sortHead: { minWidth: space.xxl + space.sm, minHeight: MIN_TOUCH, alignItems: 'flex-end', justifyContent: 'center' },
  activeHead: { fontFamily: type.headline.fontFamily },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: MIN_TOUCH + space.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.card,
  },
  rank: { minWidth: space.lg },
  player: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  stat: { minWidth: space.xxl + space.sm, alignItems: 'flex-end', textAlign: 'right' },
  faded: { opacity: 0.35, gap: space.md },
  fakeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
}));
