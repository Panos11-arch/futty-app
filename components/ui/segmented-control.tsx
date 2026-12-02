import { Pressable, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** testID: for end-to-end tests (.maestro). */
export type SegmentedOption<T extends string> = { value: T; label: string; testID?: string };

export type SegmentedControlProps<T extends string> = {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** What the choice is about, e.g. "Who pays". */
  accessibilityLabel: string;
  /** On a night header: a dark track with a green selected pill (Rankings, image 27). Otherwise a surface pill track whose selected segment is filled (Futty Redesign 2). */
  onDark?: boolean;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  onDark = false,
}: SegmentedControlProps<T>) {
  const styles = useStyles();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.track, onDark && styles.darkTrack]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            hitSlop={SLOP}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={[styles.segment, selected && (onDark ? styles.darkSelected : styles.selected)]}>
            <Text
              variant="callout"
              tone={onDark ? (selected ? 'greenInk' : 'onNightMuted') : 'muted'}
              style={[styles.label, selected && !onDark && styles.selectedLabel]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Segments are chip height; the track's padding and this slop make the hit area 44. */
const SLOP = { top: (MIN_TOUCH - controlSize.chip) / 2, bottom: (MIN_TOUCH - controlSize.chip) / 2 };

const useStyles = makeStyles(({ colors, hairline }) => ({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: space.xs,
    gap: space.xs,
  },
  darkTrack: { backgroundColor: colors.night, borderColor: colors.night },
  segment: {
    flex: 1,
    minHeight: controlSize.chip,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.selectedFill },
  selectedLabel: { color: colors.onSelected },
  darkSelected: { backgroundColor: colors.green },
  label: { textAlign: 'center' },
}));
