// P4b: a La Rouleta's table (spec 13 "La Rouleta quick tournaments"; design
// canvas row 2, screen 6): # / Team / P / W / D / GD / Pts, as the server
// orders it (the league's tie-breaks). Kept as it was when the finals were
// filled, so it always matches who plays the final. The viewer's team row is
// filled (greenSoft) and reports selected. Futty Redesign 2: the tournament
// group table's layout (group-standings.tsx): fixed tabular columns that grow
// with the text, and from 120% text the table scrolls sideways instead of
// cutting names.
import { ScrollView, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { Card } from '@/components/ui/card';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { signedNumber } from '@/lib/match/competition-api';
import type { RouletaRow } from '@/lib/match/la-rouleta-games';
import { makeStyles } from '@/lib/theme';

type Column = { key: string; readonly label: string; readonly spoken: string; value: (r: RouletaRow) => string };

/** The league table's words, except GD (read when shown). */
const COLUMNS: Column[] = [
  {
    key: 'played',
    get label() {
      return t('leagues.standings.columns.played');
    },
    get spoken() {
      return t('leagues.standings.spoken.played');
    },
    value: (r) => String(r.played),
  },
  {
    key: 'won',
    get label() {
      return t('leagues.standings.columns.won');
    },
    get spoken() {
      return t('leagues.standings.spoken.won');
    },
    value: (r) => String(r.won),
  },
  {
    key: 'drawn',
    get label() {
      return t('leagues.standings.columns.drawn');
    },
    get spoken() {
      return t('leagues.standings.spoken.drawn');
    },
    value: (r) => String(r.drawn),
  },
  {
    key: 'gd',
    get label() {
      return t('laRouleta.games.gd');
    },
    get spoken() {
      return t('leagues.standings.spoken.diff');
    },
    value: (r) => signedNumber(r.goalDifference),
  },
  {
    key: 'points',
    get label() {
      return t('leagues.standings.columns.points');
    },
    get spoken() {
      return t('leagues.standings.spoken.points');
    },
    value: (r) => String(r.points),
  },
];

function rowLabel(r: RouletaRow): string {
  const cells = COLUMNS.map((c) => t('leagues.standings.cell', { column: c.spoken, value: c.value(r) }));
  return [`${r.position}`, r.name, ...cells].join(', ');
}

const STAT = space.xl + space.xs;
const POS = space.lg + space.xs;
const TEAM_MIN = space.xxl * 5;

export function RouletaTable({ rows, myTeamIds }: { rows: RouletaRow[]; myTeamIds: string[] }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { scale, large } = useTextScale();
  const w = (base: number) => ({ width: Math.ceil(base * Math.max(1, scale)) });
  const team = [styles.team, large && { minWidth: TEAM_MIN * scale }];
  const table = (
    <View style={styles.table}>
      <View style={styles.headRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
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
      {rows.map((r) => {
        const mine = myTeamIds.includes(r.teamId);
        return (
          <View
            key={r.teamId}
            testID={mine ? 'la-rouleta-table-row-mine' : 'la-rouleta-table-row'}
            accessible
            accessibilityLabel={rowLabel(r)}
            accessibilityState={{ selected: mine }}
            style={[styles.row, mine && styles.mine]}>
            <Text variant="callout" tabular style={[styles.pos, w(POS)]}>
              {String(r.position)}
            </Text>
            <Text variant={mine ? 'headline' : 'callout'} style={team} testID="la-rouleta-table-team">
              {r.name}
            </Text>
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
    <Card testID="la-rouleta-table" padded={false}>
      <Text variant="headline" style={styles.title} accessibilityRole="header">
        {t('laRouleta.games.table')}
      </Text>
      {large ? (
        <ScrollView horizontal testID="la-rouleta-table-scroll" contentContainerStyle={styles.scrollContent}>
          {table}
        </ScrollView>
      ) : (
        table
      )}
    </Card>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  title: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  table: { flexGrow: 1, paddingHorizontal: space.sm, paddingBottom: space.md, gap: space.xs / 2 },
  scrollContent: { flexGrow: 1 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    minHeight: MIN_TOUCH,
    borderRadius: radius.pill,
  },
  mine: { backgroundColor: colors.greenSoft },
  pos: { textAlign: 'center' },
  team: { flex: 1 },
  stat: { textAlign: 'right' },
  pts: { fontFamily: type.title.fontFamily },
}));
