// S21: a footballer's details: name, nationality, position and years
// active. On the edit screen a filled spot also offers Replace and Remove.
import { View } from 'react-native';

import { FootballerFlag } from '@/components/games/footballer-flag';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type Footballer, positionName, yearsActive } from '@/lib/dream-teams';
import { countryText } from '@/lib/flags';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type FootballerSheetProps = {
  footballer: Footballer | null;
  onClose: () => void;
  /** Edit screen only. */
  onReplace?: () => void;
  onRemove?: () => void;
  /** Once the sheet has left the screen (see Sheet's onDismissed). */
  onDismissed?: () => void;
};

export function FootballerSheet({ footballer, onClose, onReplace, onRemove, onDismissed }: FootballerSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const years = footballer ? yearsActive(footballer.activeFrom, footballer.activeTo) : null;
  // [id, label, value]: the id (never the words) says where the flag goes.
  const rows: [string, string, string | null][] = footballer
    ? [
        ['nationality', t('games.clues.nationality'), countryText(footballer.nationality, footballer.countryCode)],
        ['position', t('games.clues.position'), positionName(footballer.position)],
        ['active', t('games.clues.active'), years],
      ]
    : [];
  return (
    <Sheet
      visible={footballer !== null}
      onClose={onClose}
      onDismissed={onDismissed}
      title={footballer?.name ?? ''}
      primaryAction={onReplace ? { label: t('games.dream.replace'), onPress: onReplace, testID: 'dream-team-replace' } : undefined}
      secondaryAction={onRemove ? { label: t('games.dream.remove'), onPress: onRemove, testID: 'dream-team-remove' } : undefined}>
      <View style={styles.rows} testID="dream-team-footballer-sheet">
        {rows
          .filter((row): row is [string, string, string] => Boolean(row[2]))
          .map(([id, label, value]) => (
            <View key={id} style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
              <Text variant="callout" tone="inkMuted">
                {label}
              </Text>
              <View style={styles.value}>
                {id === 'nationality' && footballer ? <FootballerFlag footballer={footballer} size={space.lg} /> : null}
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
