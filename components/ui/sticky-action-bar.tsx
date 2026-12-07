import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { hairline, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { formatEuros } from '@/lib/money/format';
import { useTranslation } from '@/lib/i18n';

export type StickyActionBarProps = {
  /** The server's total, in integer cents. Omit when there's no amount. */
  totalCents?: number;
  totalLabel?: string;
  actionLabel: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** For end-to-end tests (.maestro): the action button's testID. */
  actionTestID?: string;
};

/** Pinned to the bottom of a screen, above the home indicator. */
export function StickyActionBar({
  totalCents,
  totalLabel,
  actionLabel,
  onPress,
  loading,
  disabled,
  actionTestID,
}: StickyActionBarProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View testID="sticky-action-bar" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
      {totalCents !== undefined ? (
        <View style={styles.total}>
          <Text variant="caption" tone="inkMuted">
            {totalLabel ?? t('ui.total')}
          </Text>
          <Text variant="headline" tabular>
            {formatEuros(totalCents)}
          </Text>
        </View>
      ) : null}
      <View style={styles.action}>
        <Button
          testID={actionTestID}
          label={actionLabel}
          onPress={onPress}
          loading={loading}
          disabled={disabled}
          fullWidth
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
    borderTopWidth: hairline,
    borderTopColor: colors.border,
  },
  total: { gap: 2 },
  action: { flex: 1 },
}));
