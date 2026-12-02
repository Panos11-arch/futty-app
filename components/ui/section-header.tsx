import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';

export type SectionHeaderProps = {
  title: string;
  /** A small surface pill at the end: "See all", "All games" (Futty Redesign 2). */
  action?: { label: string; onPress: () => void; testID?: string };
  /** A small count pill at the end ("2"); hidden when zero. */
  count?: number | string;
  countTone?: StatusTone;
};

export function SectionHeader({ title, action, count, countTone = 'neutral' }: SectionHeaderProps) {
  const showCount = count !== undefined && count !== 0 && count !== '';
  return (
    <View style={styles.row}>
      <Text variant="headline" accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {showCount ? <StatusPill label={String(count)} tone={countTone} size="sm" /> : null}
      {action ? (
        <Button label={action.label} variant="secondary" size="sm" onPress={action.onPress} testID={action.testID} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1 },
});
