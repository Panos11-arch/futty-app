// Bug hunt 15 December, bugs 5 and 19: a short label under a button
// broke inside a word at large text («Κοινοποίη / ση», «ημερο / λόγιο»).
// Each word is its own one-line piece in a row that wraps, so lines break
// only between words; a word too wide for the column shrinks to fit rather
// than break. Hidden from screen readers: the button carries the label.
import { View, type TextStyle } from 'react-native';

import { Text } from '@/components/ui';
import type { TextProps } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** How small a word may get before it fits: half its size. */
const MIN_WORD_SCALE = 0.5;

export function WholeWords({
  label,
  variant = 'caption',
  testID,
  textStyle,
}: {
  label: string;
  variant?: TextProps['variant'];
  testID?: string;
  textStyle?: TextStyle;
}) {
  const styles = useStyles();
  const words = label.split(/\s+/).filter(Boolean);
  return (
    <View testID={testID} style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {words.map((word, i) => (
        <Text
          key={`${i}-${word}`}
          variant={variant}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={MIN_WORD_SCALE}
          style={[styles.word, textStyle]}>
          {word}
        </Text>
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  // A space's width between words; lines centred under the button.
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.xs, alignSelf: 'stretch' },
  word: { maxWidth: '100%', textAlign: 'center' },
}));
