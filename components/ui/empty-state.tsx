import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTheme } from '@/lib/theme';

export type EmptyStateProps = {
  icon: IconSymbolName;
  /** One line, sentence case. */
  message: string;
  action?: { label: string; onPress: () => void };
  /** A feature's empty state (9A Futty Night, spec 15 section 0.2.1): the
   *  icon in the feature's colour on its Soft circle. Without one, grey. */
  feature?: Feature;
};

export function EmptyState({ icon, message, action, feature }: EmptyStateProps) {
  const { colors } = useTheme();
  const look = feature ? FEATURE_LOOK[feature] : null;
  return (
    <View style={styles.wrap}>
      <View testID="empty-state-icon" style={look ? [styles.circle, { backgroundColor: colors[look.soft] }] : undefined}>
        <IconSymbol name={icon} size={ICON.regular} color={look ? colors[look.ink] : colors.inkMuted} />
      </View>
      <Text variant="body" tone="inkMuted" style={styles.message}>
        {message}
      </Text>
      {/* Button keeps to the start of a column (alignSelf 'flex-start'): a
          full-width row centres it under the line (Android bug hunt 22). */}
      {action ? (
        <View testID="empty-state-action" style={styles.action}>
          <Button label={action.label} variant="secondary" onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl, paddingHorizontal: space.lg },
  message: { textAlign: 'center' },
  action: { flexDirection: 'row', justifyContent: 'center', alignSelf: 'stretch' },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
