import { View } from 'react-native';

import { IconButton } from '@/components/ui/icon-button';
import { controlSize, floatShadow, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** The floating + (Futty Redesign 2, 05 Community), bottom right over the list, above the tab bar. */
export function Fab({ onPress, accessibilityLabel }: { onPress: () => void; accessibilityLabel: string }) {
  const styles = useStyles();
  return (
    <View style={styles.fab}>
      <IconButton
        testID="community-fab"
        icon="plus"
        variant="green"
        circle="fab"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  fab: {
    position: 'absolute',
    right: space.lg,
    bottom: space.lg,
    width: controlSize.circle.fab,
    height: controlSize.circle.fab,
    borderRadius: radius.pill,
    ...floatShadow,
  },
}));
