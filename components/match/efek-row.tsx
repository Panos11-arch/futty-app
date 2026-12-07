// E1: one row of the EFEK lists (teams signed up, a team's players, the
// captain's friends): a circle in front, the name (wrapping between words,
// never cut), a grey line under it, and a small pill or button at the end.
// From 120% text the end moves under the name (common rules 9).
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function EfekRow({
  leading,
  title,
  subtitle,
  end,
  testID,
}: {
  leading: ReactNode;
  title: string;
  subtitle?: string | null;
  /** A small pill or an in-card button. */
  end?: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const { large } = useTextScale();
  return (
    <View testID={testID} style={styles.row}>
      {leading}
      <View style={[styles.body, large ? styles.stacked : styles.inline]}>
        <View style={styles.text}>
          <Text variant="body" testID={testID ? `${testID}-name` : undefined}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="callout" tone="inkMuted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {end ? <View style={large ? styles.endStacked : null}>{end}</View> : null}
      </View>
    </View>
  );
}

/** A small grey (or toned) fact pill at a row's end. */
export function EndPill({ label, tone = 'neutral', testID }: { label: string; tone?: StatusTone; testID?: string }) {
  return <StatusPill label={label} tone={tone} size="sm" testID={testID} />;
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH, paddingVertical: space.sm },
  body: { flex: 1, gap: space.sm },
  inline: { flexDirection: 'row', alignItems: 'center' },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  text: { flexShrink: 1, flexGrow: 1 },
  endStacked: { alignSelf: 'flex-start' },
}));
