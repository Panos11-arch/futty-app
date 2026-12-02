// S21: a footballer's details: name, nationality, position and years
// active. On the edit screen a filled spot also offers Replace and Remove.
import { View } from 'react-native';

import { FootballerFlag } from '@/components/games/footballer-flag';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type Footballer, yearsActive } from '@/lib/dream-teams';
import { makeStyles } from '@/lib/theme';

export type FootballerSheetProps = {
  footballer: Footballer | null;
  onClose: () => void;
  /** Edit screen only. */
  onReplace?: () => void;
  onRemove?: () => void;
};

const POSITION_NAMES = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' } as const;

export function FootballerSheet({ footballer, onClose, onReplace, onRemove }: FootballerSheetProps) {
  const styles = useStyles();
  const years = footballer ? yearsActive(footballer.activeFrom, footballer.activeTo) : null;
  const rows: [string, string | null][] = footballer
    ? [
        ['Nationality', footballer.nationality],
        ['Position', POSITION_NAMES[footballer.position]],
        ['Years active', years],
      ]
    : [];
  return (
    <Sheet
      visible={footballer !== null}
      onClose={onClose}
      title={footballer?.name ?? ''}
      primaryAction={onReplace ? { label: 'Replace', onPress: onReplace, testID: 'dream-team-replace' } : undefined}
      secondaryAction={onRemove ? { label: 'Remove', onPress: onRemove, testID: 'dream-team-remove' } : undefined}>
      <View style={styles.rows} testID="dream-team-footballer-sheet">
        {rows
          .filter((row): row is [string, string] => Boolean(row[1]))
          .map(([label, value]) => (
            <View key={label} style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
              <Text variant="callout" tone="inkMuted">
                {label}
              </Text>
              <View style={styles.value}>
                {label === 'Nationality' && footballer ? <FootballerFlag footballer={footballer} size={space.lg} /> : null}
                <Text variant="body">{value}</Text>
              </View>
            </View>
          ))}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  rows: { gap: space.md },
  value: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
}));
