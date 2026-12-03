// Futty Redesign 2: the hub's and the leaderboard's top row, a circle Back
// on the canvas. It stays above the scroll, so nothing passes under the
// status bar.
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIconButton } from '@/components/ui/line-icon-button';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

export function GamesHeader({ onBack, backTestID }: { onBack: () => void; backTestID: string }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
      <LineIconButton icon="chevronLeft" onPress={onBack} testID={backTestID} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: { backgroundColor: colors.canvas, paddingHorizontal: space.lg, paddingBottom: space.sm, alignItems: 'flex-start' },
}));
