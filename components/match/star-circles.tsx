// "How was the game?" (N3, spec 05 section 17): 1 to 5 stars as five 44 pt
// circles. Choosing one fills it and every circle before it; the chosen one
// reports itself selected (a radio group, so a screen reader says "3 stars,
// selected, 3 of 5").
import { Pressable, View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

export const STAR_VALUES = [1, 2, 3, 4, 5] as const;

export const starsLabel = (n: number) => tCount('match.feedback.stars', n);

export function StarCircles({
  value,
  onChange,
  disabled = false,
  testID,
}: {
  value: number | null;
  onChange: (stars: number) => void;
  disabled?: boolean;
  testID: string;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={t('match.feedback.starsLabel')} style={styles.row}>
      {STAR_VALUES.map((n) => {
        const filled = value !== null && n <= value;
        const selected = value === n;
        return (
          <Pressable
            key={n}
            testID={`${testID}-${n}`}
            accessibilityRole="radio"
            accessibilityLabel={starsLabel(n)}
            accessibilityState={{ selected, checked: selected, disabled }}
            disabled={disabled}
            onPress={() => onChange(n)}
            style={[styles.circle, filled ? styles.on : styles.off]}>
            <IconSymbol
              name={filled ? 'star.fill' : 'star'}
              size={ICON.regular}
              color={filled ? colors.greenInk : colors.muted}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  on: { backgroundColor: colors.green },
  off: { backgroundColor: colors.surface, borderWidth: hairline * 2, borderColor: colors.border },
}));
