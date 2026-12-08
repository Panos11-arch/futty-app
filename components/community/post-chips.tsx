// Community polish (30 November): a squad post's facts as highlighted
// chips, each with its own token colour and a line icon: spots, level,
// place, day and time (lib/community-feed.ts postChips).
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text, useToneColour, type TextTone } from '@/components/ui/text';
import { radius, space, type ColorName } from '@/constants/futty-theme';
import { keepLastWords, type PostChip, type PostChipKey } from '@/lib/community-feed';
import { makeStyles, useTheme } from '@/lib/theme';

/** Background and ink per chip. Never green text on light: spots use the
 *  darker positive green on the soft green tint. */
const LOOK: Record<PostChipKey, { bg: ColorName; tone: TextTone }> = {
  spots: { bg: 'greenSoft', tone: 'positive' },
  level: { bg: 'infoLight', tone: 'info' },
  place: { bg: 'fill', tone: 'ink' },
  city: { bg: 'fill', tone: 'ink' },
  format: { bg: 'fill', tone: 'ink' },
  when: { bg: 'warningLight', tone: 'warning' },
};

function ChipView({ chip, testID }: { chip: PostChip; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = LOOK[chip.key];
  const ink = useToneColour(look.tone);
  return (
    <View testID={testID} style={[styles.chip, { backgroundColor: colors[look.bg] }]}>
      <IconSymbol name={chip.icon} size={ICON.small} color={ink} />
      {/* Wraps inside the pill, never cut (N4b-3a). */}
      <Text variant="caption" tone={look.tone} style={styles.label}>
        {keepLastWords(chip.label)}
      </Text>
    </View>
  );
}

/** The chips for one post; read by VoiceOver as one line. */
export function PostChips({ chips, itemId }: { chips: PostChip[]; itemId: string }) {
  const styles = useStyles();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={chips.map((c) => c.label).join(', ')}
      testID={`feed-post-chips-${itemId}`}>
      {chips.map((chip) => (
        <ChipView key={chip.key} chip={chip} testID={`feed-post-${chip.key}-${itemId}`} />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
  label: { flexShrink: 1 },
}));
