import { View } from 'react-native';

import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** Unread: the small green dot. The row's label says it in words. */
export function UnreadDot() {
  const styles = useStyles();
  return <View testID="notification-unread-dot" style={styles.dot} />;
}

const useStyles = makeStyles(({ colors }) => ({
  dot: { width: space.sm, height: space.sm, borderRadius: radius.pill, backgroundColor: colors.positive },
}));
