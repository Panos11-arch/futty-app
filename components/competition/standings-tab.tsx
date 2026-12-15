// Standings (SofaScore 15): "Standings appearance" Short | Full | Form, one
// table per season table (or division), computed on the server
// (get_competition_standings: points, goal difference, goals scored,
// head-to-head, team name). A coloured line marks a row's zone (promotion,
// Division 1 or 2, relegation) with a legend, and an expandable "Rules" shows
// the server's tiebreaker text. My own teams' rows sit on greenSoft.
// Futty Redesign 2 (R4b): a card of rows with the team circle in front and the
// numbers in fixed tabular columns that grow with the text size; from 120%
// text the table scrolls sideways instead of squeezing or cutting names.
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { useTextScale } from '@/lib/use-text-scale';
import { TeamLink } from '@/components/competition/team-link';
import { WaitingPool } from '@/components/match/league-sections';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FormBadge } from '@/components/ui/form-badge';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space, type ColorName } from '@/constants/futty-theme';
import { divisionName, standingsColumns, type StandingRow, type StandingsView, type StandingZone } from '@/lib/match/competition-api';
import { spokenResult } from '@/lib/match/power-ranking-api';
import { t, useTranslation } from '@/lib/i18n';
import type { useCompetitionStandings } from '@/lib/match/use-competition';
import { makeStyles, useTheme } from '@/lib/theme';
import { keyboardListProps, keyboardScrollProps, useKeyboardInset } from '@/lib/keyboard';
import { standingsRulesText } from '@/lib/match/standings-rules';

type Zone = Exclude<StandingZone, null>;

/** A zone's colour; its label is read when shown (N4b-5b). */
const zoneLook = (zone: Zone, colour: ColorName) => ({
  colour,
  get label() {
    return t(`leagues.standings.zones.${zone}`);
  },
});

export const ZONE_LOOK: Record<Zone, { readonly label: string; colour: ColorName }> = {
  promotion: zoneLook('promotion', 'positive'),
  division_1: zoneLook('division_1', 'positive'),
  division_2: zoneLook('division_2', 'info'),
  relegation: zoneLook('relegation', 'danger'),
};

const viewsOf = (tr: (key: string) => string): { value: StandingsView; label: string; testID: string }[] => [
  { value: 'short', label: tr('leagues.standings.views.short'), testID: 'standings-view-short' },
  { value: 'full', label: tr('leagues.standings.views.full'), testID: 'standings-view-full' },
  { value: 'form', label: tr('leagues.standings.views.form'), testID: 'standings-view-form' },
];

/** "points 12" («βαθμοί 12»): one column as VoiceOver reads it. */
export function spokenCell(column: { spoken: string }, value: string): string {
  return t('leagues.standings.cell', { column: column.spoken, value });
}

function rowLabel(r: StandingRow, view: StandingsView): string {
  const cols = standingsColumns(view).map((c) => spokenCell(c, c.value(r)));
  const form = view === 'form' && r.form.length > 0 ? [t('leagues.standings.formSpoken', { results: r.form.map(spokenResult).join(', ') })] : [];
  const zone = r.zone ? [ZONE_LOOK[r.zone].label] : [];
  return [`${r.pos}`, r.teamName, ...cols, ...form, ...zone].join(', ');
}

/** A number column's width at 100% text; it grows with the text so columns stay lined up. */
const STAT = space.xl + space.xs;
const POS = space.lg + space.xs;
const FORM = space.xxl * 2;
/** The team column's least width once the table scrolls sideways. */
const TEAM_MIN = space.xxl * 5;
const TEAM_CIRCLE = space.xl + space.lg;

function Table({ name, rows, view, myTeamIds, showName }: { name: string; rows: StandingRow[]; view: StandingsView; myTeamIds: Set<string>; showName: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { scale, large } = useTextScale();
  const columns = standingsColumns(view);
  const zones = [...new Set(rows.map((r) => r.zone).filter((z): z is Exclude<StandingZone, null> => !!z))];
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
        {view === 'form' ? (
          <Text variant="caption" tone="inkMuted" style={w(FORM)}>
            {t('leagues.standings.form')}
          </Text>
        ) : null}
        {columns.map((c) => (
          <Text key={c.key} variant="caption" tone="inkMuted" tabular style={[styles.stat, w(STAT)]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.length === 0 ? (
        <Text variant="callout" tone="inkMuted" style={styles.tableName}>
          {t('leagues.standings.noTeams')}
        </Text>
      ) : null}
      {rows.map((r) => {
        const mine = myTeamIds.has(r.teamId);
        return (
          <View
            key={r.teamId}
            testID={mine ? 'standings-row-mine' : 'standings-row'}
            accessible
            accessibilityLabel={rowLabel(r, view)}
            style={[styles.row, mine && styles.mine]}>
            <View style={[styles.zone, r.zone ? { backgroundColor: colors[ZONE_LOOK[r.zone].colour] } : null]} />
            <Text variant="callout" tabular style={[styles.pos, w(POS)]}>
              {String(r.pos)}
            </Text>
            <View style={team}>
              <TeamLink teamId={r.teamId} name={r.teamName} size={TEAM_CIRCLE} />
            </View>
            {view === 'form' ? (
              <View style={[styles.form, w(FORM)]}>
                {r.form.map((f, i) => (
                  <FormBadge key={i} result={f} label={f} accessibilityLabel={spokenResult(f)} />
                ))}
              </View>
            ) : null}
            {columns.map((c) => (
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
    <Card testID="standings-table" padded={false}>
      {showName ? (
        <Text variant="headline" style={styles.tableName}>
          {name}
        </Text>
      ) : null}
      {large ? (
        <ScrollView horizontal testID="standings-scroll" showsHorizontalScrollIndicator contentContainerStyle={styles.scrollContent}>
          {table}
        </ScrollView>
      ) : (
        table
      )}
      {zones.length > 0 ? (
        <View style={styles.legend}>
          {zones.map((z) => (
            <View key={z} style={styles.legendItem} testID={`standings-zone-${z}`}>
              <View style={[styles.legendSwatch, { backgroundColor: colors[ZONE_LOOK[z].colour] }]} />
              <Text variant="caption" tone="inkMuted">
                {ZONE_LOOK[z].label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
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
        testID="standings-rules"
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
        <Text variant="callout" tone="inkMuted" style={styles.rulesText} testID="standings-rules-text">
          {text}
        </Text>
      ) : null}
    </Card>
  );
}

export function StandingsTab({
  standings,
  myTeamIds,
  waitingPoolHubId,
  onSeeMatches,
}: {
  /** The page loads the standings once (By team and the team filter use its teams too). */
  standings: ReturnType<typeof useCompetitionStandings>;
  myTeamIds: Set<string>;
  /** A city league in divisions: its waiting pool under the tables. */
  waitingPoolHubId: string | null;
  onSeeMatches: () => void;
}) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { t } = useTranslation();
  const [view, setView] = useState<StandingsView>('short');
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await standings.reload();
    setRefreshing(false);
  };

  return (
    <ScrollView
      testID="competition-standings"
      contentContainerStyle={styles.content}
      style={{ marginBottom: keyboardInset }}
      {...keyboardListProps}
      {...keyboardScrollProps}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <SegmentedControl options={viewsOf(t)} value={view} onChange={setView} accessibilityLabel={t('leagues.standings.appearance')} />
      {standings.status === 'loading' ? (
        <View testID="competition-standings-skeleton" style={styles.content}>
          <SkeletonBlock width="100%" height={240} />
        </View>
      ) : null}
      {standings.status === 'error' ? (
        <Banner tone="danger" message={t('leagues.standings.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: standings.reload }} />
      ) : null}
      {standings.status === 'ready' && standings.standings.tables.length === 0 ? (
        <EmptyState icon="trophy.fill" message={t('leagues.standings.empty')} action={{ label: t('leagues.standings.seeMatches'), onPress: onSeeMatches }} />
      ) : null}
      {standings.status === 'ready'
        ? standings.standings.tables.map((table) => (
            <Table
              key={table.id}
              name={divisionName(table.name)}
              rows={table.rows}
              view={view}
              myTeamIds={myTeamIds}
              showName={standings.standings.tables.length > 1}
            />
          ))
        : null}
      {standings.status === 'ready' && standings.standings.tables.length > 0 ? <Rules text={standingsRulesText(standings.standings)} /> : null}
      {/* G4a: the banner ad under the table (none on Premium Plus). */}
      {standings.status === 'ready' && standings.standings.tables.length > 0 ? <AdBanner testID="competition-standings-ad" /> : null}
      {waitingPoolHubId ? <WaitingPool hubId={waitingPoolHubId} /> : null}
    </ScrollView>
  );
}

const CHEVRON = space.xxl + space.xs;

const useStyles = makeStyles(({ colors, type }) => ({
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  flex: { flex: 1 },
  table: { flexGrow: 1, paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.xs / 2 },
  scrollContent: { flexGrow: 1 },
  tableName: { paddingHorizontal: space.lg, paddingTop: space.md },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingRight: space.md, paddingVertical: space.sm },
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
  // My own teams: the light positive colour (Futty Redesign 2).
  mine: { backgroundColor: colors.greenSoft },
  zone: { width: space.xs, alignSelf: 'stretch', borderRadius: radius.pill, marginLeft: space.xs, marginRight: space.sm },
  zoneSpace: { width: space.xs, marginLeft: space.xs, marginRight: space.sm },
  pos: { textAlign: 'center' },
  team: { flex: 1 },
  form: { flexDirection: 'row', gap: space.xs / 2 },
  stat: { textAlign: 'right' },
  pts: { fontFamily: type.title.fontFamily },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, padding: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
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
