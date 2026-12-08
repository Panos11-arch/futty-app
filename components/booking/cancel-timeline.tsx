// The cancellation moments as a timeline (spec 13 "Venue cancellation
// policy", "What players see"): the booking's "Cancelling" card, checkout's
// "If you pay now" and the venue's example. The rows come from
// lib/cancel-moments.ts, already in words; this only lays them out, with
// "Now" and the time left on the window that applies.
import { View } from 'react-native';

import { Card, StatusPill, Text } from '@/components/ui';
import { hairline, radius, space } from '@/constants/futty-theme';
import type { TimelineRow } from '@/lib/cancel-moments';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type CancelTimelineProps = {
  /** "Cancelling", "If you pay now", "What players see". */
  title: string;
  /** A line under the title (the venue's example). */
  subtitle?: string;
  rows: TimelineRow[];
  testID?: string;
};

export function CancelTimeline({ title, subtitle, rows, testID = 'cancel-timeline' }: CancelTimelineProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Card testID={testID}>
      <View style={styles.header}>
        <Text variant="headline" accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="callout" tone="inkMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.rows}>
        {rows.map((row, i) => (
          <View key={row.key} testID={`${testID}-${row.key}`} style={styles.row}>
            <View style={styles.rail}>
              <View style={[styles.dot, styles[row.key], row.current && styles.dotNow]} />
              {i < rows.length - 1 ? <View style={styles.line} /> : null}
            </View>
            <View style={styles.body}>
              <View style={styles.titleRow}>
                <Text variant={row.current ? 'headline' : 'body'} tabular style={styles.grow}>
                  {row.title}
                </Text>
                {row.current ? <StatusPill testID={`${testID}-now`} label={t('cancel.now')} tone="positive" size="sm" /> : null}
              </View>
              {row.left ? (
                <Text variant="callout" tone="inkMuted" testID={`${testID}-left`}>
                  {row.left}
                </Text>
              ) : null}
              {row.details.map((line) => (
                <Text key={line} variant="callout" tone={row.key === 'fee' ? 'positive' : 'inkMuted'}>
                  {line}
                </Text>
              ))}
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

const DOT = space.md;

const useStyles = makeStyles(({ colors }) => ({
  header: { gap: space.xs, marginBottom: space.md },
  rows: { gap: 0 },
  row: { flexDirection: 'row', gap: space.md },
  rail: { width: DOT, alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: radius.pill, marginTop: space.xs },
  dotNow: { borderWidth: 2, borderColor: colors.ink },
  line: { flex: 1, width: hairline * 2, backgroundColor: colors.border, marginVertical: space.xs },
  free: { backgroundColor: colors.green },
  fee: { backgroundColor: colors.warning },
  none: { backgroundColor: colors.danger },
  kickoff: { backgroundColor: colors.ink },
  body: { flex: 1, gap: space.xs, paddingBottom: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
}));
