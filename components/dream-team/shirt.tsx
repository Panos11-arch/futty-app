// S21: a filled spot's shirt, with a stripe across the chest in the
// player's country colours. The colours are data from the server (the
// flag's colours on Wikidata), never theme colours; with none, the stripe
// is the neutral fill.
import Svg, { ClipPath, Defs, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/lib/theme';

const SHIRT = 'M8 2 L16 2 Q20 6 24 2 L32 2 L40 10 L34 16 L32 14 L32 38 L8 38 L8 14 L6 16 L0 10 Z';
const VIEW = { width: 40, height: 40 } as const;
const STRIPE = { y: 18, height: 8 } as const;

export function Shirt({ colours, size }: { colours: string[]; size: number }) {
  const { colors } = useTheme();
  const bands = colours.length > 0 ? colours : [colors.fill];
  const width = VIEW.width / bands.length;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} accessible={false}>
      <Defs>
        <ClipPath id="shirt">
          <Path d={SHIRT} />
        </ClipPath>
      </Defs>
      <Path d={SHIRT} fill={colors.surface} />
      {bands.map((colour, i) => (
        <Rect
          key={`${colour}-${i}`}
          testID="shirt-stripe"
          x={i * width}
          y={STRIPE.y}
          width={width}
          height={STRIPE.height}
          fill={colour}
          clipPath="url(#shirt)"
        />
      ))}
      <Path d={SHIRT} fill="none" stroke={colors.border} strokeWidth={1} />
    </Svg>
  );
}
