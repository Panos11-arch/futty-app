// Home's four quick actions (Futty Redesign 2, 04 Home): 62-point round buttons
// with a label under each. Nothing that loads sits above them, so they never
// move under a finger. "Join an event" opens the events list (S10B).
import { type Href, router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { makeStyles, useTheme } from '@/lib/theme';

export type QuickAction = { label: string; icon: IconSymbolName; href: Href; testID: string };

export const QUICK_ACTIONS: QuickAction[] = [
  // tab-book is kept from before S2 (Maestro: .maestro/subflows/open-tab.yaml).
  { label: 'Book a pitch', icon: 'calendar', href: '/book', testID: 'tab-book' },
  { label: 'Find a match', icon: 'soccerball', href: { pathname: '/squads', params: { view: 'players' } }, testID: 'home-action-find-match' },
  { label: 'Leagues', icon: 'trophy.fill', href: '/leagues', testID: 'home-action-leagues' },
  { label: 'Join an event', icon: 'flag.fill', href: '/events', testID: 'home-action-event' },
];

export function QuickActions() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      {QUICK_ACTIONS.map((action) => (
        <Pressable
          key={action.testID}
          testID={action.testID}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={() => {
            haptic.tap();
            router.push(action.href);
          }}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <View testID="quick-action-circle" style={styles.circle}>
            <IconSymbol name={action.icon} size={ICON.large} color={colors.green} />
          </View>
          <Text variant="caption" style={styles.label} numberOfLines={2}>
            {action.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  action: { flex: 1, alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  pressed: { opacity: 0.7 },
  circle: {
    width: controlSize.circle.quick,
    height: controlSize.circle.quick,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { textAlign: 'center' },
}));
