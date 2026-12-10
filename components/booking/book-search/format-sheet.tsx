// The Format chip's sheet: one format; picking one closes it. R5a: the
// formats are pills, the current one filled.
import { View } from 'react-native';

import { Chip, Sheet } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { PITCH_FORMATS } from '@/lib/booking';
import { gameFormatLabel } from '@/lib/i18n/game-format';

import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type FormatSheetProps = {
  visible: boolean;
  onClose: () => void;
  value: string;
  onPick: (format: string) => void;
};

export function FormatSheet({ visible, onClose, value, onPick }: FormatSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('venuePage.book.format')}>
      <View style={styles.wrap}>
        {PITCH_FORMATS.map((f) => (
          <Chip key={f} testID={`book-format-${f}`} label={gameFormatLabel(f)} selected={f === value} onPress={() => onPick(f)} />
        ))}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.sm },
}));
