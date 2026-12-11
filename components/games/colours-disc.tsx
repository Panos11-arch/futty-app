// Guess the player's clue 4 (phone test, 11 December; decided by Anghelo):
// the flag's colours as equal vertical bands, left to right in the stored
// order, in a circle the size of a round Flag. Never the flag itself (its
// layout, emblem or band widths), so clue 4 doesn't give away clue 5. The
// colours are data from the server, never theme colours; with none, the
// neutral fill. Its words are in the row beside it, so the disc is hidden
// from screen readers. Each Svg keeps its own ids, so one clip id is enough.
import Svg, { Circle, ClipPath, Defs, Rect } from 'react-native-svg';

import { hairline } from '@/constants/futty-theme';
import { useTheme } from '@/lib/theme';

const VIEW = 100;

export function ColoursDisc({ colours, size, testID }: { colours: readonly string[]; size: number; testID?: string }) {
  const { colors } = useTheme();
  const bands = colours.length > 0 ? colours : [colors.fill];
  const width = VIEW / bands.length;
  return (
    <Svg
      testID={testID}
      width={size}
      height={size}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Defs>
        <ClipPath id="disc">
          <Circle cx={VIEW / 2} cy={VIEW / 2} r={VIEW / 2} />
        </ClipPath>
      </Defs>
      {bands.map((colour, i) => (
        <Rect
          key={`${colour}-${i}`}
          testID="colours-band"
          x={i * width}
          y={0}
          width={width}
          height={VIEW}
          fill={colour}
          clipPath="url(#disc)"
        />
      ))}
      <Circle
        cx={VIEW / 2}
        cy={VIEW / 2}
        r={VIEW / 2 - (hairline * VIEW) / size / 2}
        fill="none"
        stroke={colors.border}
        strokeWidth={(hairline * VIEW) / size}
      />
    </Svg>
  );
}
