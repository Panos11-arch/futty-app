// S10A Standings (SofaScore 15): one table per group, A to D, computed on the
// server (points, goal difference, goals scored, head-to-head, then the
// organiser's draw). A green line marks the top two, who reach the
// quarter-finals; my own teams sit on greenSoft. "Rules" opens the server's
// tiebreak line. Futty Redesign 2 (R4b): as the league standings, the team
// circle in front, fixed tabular columns that grow with the text, and from
// 120% text the table scrolls sideways instead of cutting names.
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { useTextScale } from '@/components/games/use-text-scale';
import { KitTeamLink } from '@/components/competition/tournament/kit-team-link';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { signedNumber, type StandingsColumnKey } from '@/lib/match/competition-api';
import type { GroupStandings as Group, GroupRow } from '@/lib/match/tournament-api';
import type { useTournamentStandings } from '@/lib/match/use-tournament';
import { makeStyles, useTheme } from '@/lib/theme';
import { standingsRulesText } from '@/lib/match/standings-rules';

type GroupColumn = { key: StandingsColumnKey; readonly label: string; readonly spoken: string; value: (r: GroupRow) => string };

/** One column; its words are the league table's, read when shown (N4b-5b). */
const column = (key: StandingsColumnKey, value: GroupColumn['value']): GroupColumn => ({
  key,
  get label() {
    return t(`leagues.standings.columns.${key}`);
  },
  get spoken() {
    return t(`leagues.standings.spoken.${key}`);
  },
  value,
});

const COLUMNS: GroupColumn[] = [
  column('played', (r) => String(r.played)),
  column('won', (r) => String(r.won)),
  column('drawn', (r) => String(r.drawn)),
  column('lost', (r) => String(r.lost)),
  column('diff', (r) => signedNumber(r.goalDiff)),
  column('points', (r) => String(r.points)),
];

function rowLabel(r: GroupRow): string {
  const cells = COLUMNS.map((c) => t('leagues.standings.cell', { column: c.spoken, value: c.value(r) }));
  return [`${r.pos}`, r.teamName, ...cells, ...(r.qualifies ? [t('leagues.standings.qualifies')] : [])].join(', ');
}

/** The ad sits under the second group. */
const AD_AFTER_GROUP = 1;

const STAT = space.xl + space.xs;
const POS = space.lg + space.xs;
const TEAM_MIN = space.xxl * 5;
const TEAM_CIRCLE = space.xl + space.lg;

function GroupTable({ group, myTeamIds }: { group: Group; myTeamIds: Set<string> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { scale, large } = useTextScale();
  const w = (base: number) => ({ width: Math.ceil(base * Math.max(1, scale)) });
  const team = [styles.team, large && { minWidth: TEAM_MIN * scale }];
  const table = (
    <View style={styles.table}>
      <View style={styles.headRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.zoneSpace} />
        <Text variant="caption" tone="inkMuted" style={[styles.pos, w(POS)]}>
          #
        </Text>
        <Text variant="caption" tone="inkMuted" style={team}>
          {t('leagues.standings.team')}
        </Text>
        {COLUMNS.map((c) => (
          <Text key={c.key} variant="caption" tone="inkMuted" tabular style={[styles.stat, w(STAT)]}>
            {c.label}
          </Text>
        ))}
      </View>
      {group.rows.map((r) => {
        const mine = myTeamIds.has(r.teamId);
        return (
          <View
            key={r.teamId}
            testID={mine ? 'tournament-standings-row-mine' : 'tournament-standings-row'}
            accessible
            accessibilityLabel={rowLabel(r)}
            style={[styles.row, mine && styles.mine]}>
            <View
              testID={r.qualifies ? 'tournament-standings-qualifies' : undefined}
              style={[styles.zone, r.qualifies ? { backgroundColor: colors.positive } : null]}
            />
            <Text variant="callout" tabular style={[styles.pos, w(POS)]}>
              {String(r.pos)}
            </Text>
            <View style={team}>
              <KitTeamLink teamId={r.teamId} name={r.teamName} kitColour={r.kitColour} size={TEAM_CIRCLE} />
            </View>
            {COLUMNS.map((c) => (
              <Text key={c.key} variant="callout" tabular style={[styles.stat, w(STAT), c.key === 'points' && styles.pts]}>
                {c.value(r)}
              </Text>
            ))}
          </View>
        );
      })}
    </View>
  );
  return (
    <Card testID={`tournament-group-${group.group}`} padded={false}>
      <Text variant="headline" style={styles.tableName} accessibilityRole="header">
        {t('leagues.standings.group', { group: group.group })}
      </Text>
      {large ? (
        <ScrollView horizontal testID={`tournament-group-${group.group}-scroll`} contentContainerStyle={styles.scrollContent}>
          {table}
        </ScrollView>
      ) : (
        table
      )}
      <View style={styles.legend} testID={`tournament-group-${group.group}-legend`}>
        <View style={[styles.legendSwatch, { backgroundColor: colors.positive }]} />
        <Text variant="caption" tone="inkMuted">
          {t('leagues.standings.qualifies')}
        </Text>
      </View>
    </Card>
  );
}

function Rules({ text }: { text: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <Card padded={false}>
      <Pressable
        testID="tournament-standings-rules"
        accessibilityRole="button"
        accessibilityLabel={t('leagues.standings.rules')}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={styles.rulesHead}>
        <Text variant="headline" style={styles.flex}>
          {t('leagues.standings.rules')}
        </Text>
        <View style={[styles.chevron, open && styles.flip]}>
          <IconSymbol name="chevron.down" size={ICON.small} color={colors.ink} />
        </View>
      </Pressable>
      {open ? (
        <Text variant="callout" tone="inkMuted" style={styles.rulesText} testID="tournament-standings-rules-text">
          {text}
        </Text>
      ) : null}
    </Card>
  );
}

export function GroupStandingsTab({
  standings,
  myTeamIds,
  onSeeMatches,
}: {
  standings: ReturnType<typeof useTournamentStandings>;
  myTeamIds: Set<string>;
  onSeeMatches: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await standings.reload();
    setRefreshing(false);
  };

  const groups = standings.status === 'ready' ? standings.standings.groups.filter((g) => g.rows.length > 0) : [];

  return (
    <ScrollView
      testID="tournament-standings"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {standings.status === 'loading' ? (
        <View testID="tournament-standings-skeleton">
          <SkeletonBlock width="100%" height={240} />
        </View>
      ) : null}
      {standings.status === 'error' ? (
        <Banner tone="danger" message={t('leagues.standings.loadFailed')} action={{ label: t('leagues.tryAgain'), onPress: standings.reload }} />
      ) : null}
      {standings.status === 'ready' && groups.length === 0 ? (
        <EmptyState icon="trophy.fill" message={t('leagues.standings.noGroups')} action={{ label: t('leagues.standings.seeMatches'), onPress: onSeeMatches }} />
      ) : null}
      {groups.map((g, i) => (
        <View key={g.group} style={styles.group}>
          <GroupTable group={g} myTeamIds={myTeamIds} />
          {i === AD_AFTER_GROUP ? <AdBanner testID="tournament-standings-ad" /> : null}
        </View>
      ))}
      {standings.status === 'ready' && groups.length > 0 ? <Rules text={standingsRulesText(standings.standings)} /> : null}
    </ScrollView>
  );
}

const CHEVRON = space.xxl + space.xs;

const useStyles = makeStyles(({ colors, type }) => ({
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  group: { gap: space.lg },
  flex: { flex: 1 },
  table: { flexGrow: 1, paddingHorizontal: space.sm, gap: space.xs / 2 },
  scrollContent: { flexGrow: 1 },
  tableName: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingRight: space.md, paddingBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingRight: space.md,
    paddingVertical: space.xs,
    minHeight: MIN_TOUCH,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  mine: { backgroundColor: colors.greenSoft },
  zone: { width: space.xs, alignSelf: 'stretch', borderRadius: radius.pill, marginLeft: space.xs, marginRight: space.sm },
  zoneSpace: { width: space.xs, marginLeft: space.xs, marginRight: space.sm },
  pos: { textAlign: 'center' },
  team: { flex: 1 },
  stat: { textAlign: 'right' },
  pts: { fontFamily: type.title.fontFamily },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs, padding: space.md },
  legendSwatch: { width: space.md, height: space.xs, borderRadius: radius.pill },
  chevron: {
    width: CHEVRON,
    height: CHEVRON,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flip: { transform: [{ rotate: '180deg' }] },
  rulesHead: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rulesText: { paddingHorizontal: space.lg, paddingBottom: space.md },
}));
