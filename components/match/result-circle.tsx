// The player's own result as a 44-point W, D or L circle (Futty Redesign 2):
// Profile's Recent games and Home's Recent results. Colour-blind friendly
// keeps its shapes, and a forfeit its words.
import { View } from 'react-native';

import { FormChip, formLabel, spokenForm } from '@/components/match/form-chips';
import { Text } from '@/components/ui/text';
import { controlSize, radius, type ColorName } from '@/constants/futty-theme';
import type { FormResult } from '@/lib/match/types';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

const LOOKS: Record<'W' | 'D' | 'L', { fill: ColorName; ink: ColorName }> = {
  W: { fill: 'formWin', ink: 'onFormWin' },
  D: { fill: 'formDraw', ink: 'onFormDraw' },
  L: { fill: 'formLoss', ink: 'onFormLoss' },
};

export function ResultCircle({ result }: { result: FormResult }) {
  const styles = useStyles();
  const { colors, colourBlind } = useTheme();
  useTranslation();
  if (colourBlind || result === 'L_forfeit') {
    return (
      <View style={styles.slot}>
        <FormChip result={result} />
      </View>
    );
  }
  const look = LOOKS[result];
  return (
    <View
      testID="form-chip"
      accessible
      accessibilityLabel={spokenForm(result)}
      style={[styles.circle, { backgroundColor: colors[look.fill] }]}>
      <Text variant="headline" style={{ color: colors[look.ink] }}>
        {formLabel(result)}
      </Text>
    </View>
  );
}

const SIZE = controlSize.circle.md;

const useStyles = makeStyles(() => ({
  slot: { minWidth: SIZE, alignItems: 'center' },
  circle: { width: SIZE, height: SIZE, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
}));
