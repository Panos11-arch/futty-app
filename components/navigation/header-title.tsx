// The title of every branded native header (app/_layout.tsx). Retest 14
// December (Part 2): at 200% the native title stayed small on Android, and on
// iPhone it was cut or ran into the back button. Drawn on the type scale, so
// it grows with the text size like the rest of the screen, on one line: a
// long title shrinks to fit (no smaller than HEADER_TITLE_MIN_SCALE), then
// ends in "…". The back button stays the native one, with its own tap area.
import { useWindowDimensions } from 'react-native';

import { Text } from '@/components/ui';
import { controlSize, space } from '@/constants/futty-theme';

/** Room kept on each side of the title for the back button and its gap. iOS
 *  centres the title, so the right side keeps the same room. */
export const HEADER_SIDE_ROOM = controlSize.circle.md + space.xl;

/** How small a long title may shrink before it ends in "…" (iOS; Android
 *  shrinks as far as it must). */
export const HEADER_TITLE_MIN_SCALE = 0.6;

export function HeaderTitle({ children }: { children: string }) {
  const { width } = useWindowDimensions();
  return (
    <Text
      variant="headline"
      accessibilityRole="header"
      numberOfLines={1}
      ellipsizeMode="tail"
      adjustsFontSizeToFit
      minimumFontScale={HEADER_TITLE_MIN_SCALE}
      style={{ maxWidth: width - 2 * HEADER_SIDE_ROOM }}>
      {children}
    </Text>
  );
}
