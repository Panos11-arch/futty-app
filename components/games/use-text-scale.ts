// The text size the player sees: our slider times the phone's own, capped at
// 200% (lib/theme/build-theme.ts). The theme alone holds only our part; React
// Native applies the phone's.
import { useWindowDimensions } from 'react-native';

import { useTheme } from '@/lib/theme';

/**
 * A circle's mark ("CP", "XO") at its 100% size: the circle doesn't grow, so
 * the letters would run out of it.
 */
export function markSize(scale: number, { fontSize, lineHeight }: { fontSize: number; lineHeight: number }) {
  return scale > 1 ? { fontSize: fontSize / scale, lineHeight: lineHeight / scale } : null;
}

/** From here the games' rows stack and the pills shorten (Panos, 3 December). */
const LARGE = 1.2;

export function useTextScale() {
  const { width, fontScale } = useWindowDimensions();
  const { textScale, maxFontSizeMultiplier } = useTheme();
  const scale = textScale * Math.min(fontScale, maxFontSizeMultiplier);
  return { scale, large: scale >= LARGE, width };
}
