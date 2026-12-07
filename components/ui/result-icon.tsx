// Right or wrong, for games and quizzes: a tick in a circle in the success
// colour, or a cross in a circle in the danger colour (theme tokens). The
// label says which, so the colour is never the only signal.
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useTranslation } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export type ResultIconProps = {
  correct: boolean;
  size?: keyof typeof ICON;
  /** Defaults to "Right" or "Wrong". */
  accessibilityLabel?: string;
  testID?: string;
};

export function ResultIcon({ correct, size = 'regular', accessibilityLabel, testID }: ResultIconProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel ?? (correct ? t('ui.right') : t('ui.wrong'))}>
      <IconSymbol
        name={correct ? 'checkmark.circle.fill' : 'xmark.circle.fill'}
        size={ICON[size]}
        color={correct ? colors.success : colors.danger}
      />
    </View>
  );
}
