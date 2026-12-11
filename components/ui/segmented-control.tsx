// UI-WRAP (phone test, 11 December): a label wraps between words only, in
// any language and at any text size. A hidden copy measures each label's
// longest word before anything shows (layout lesson 9). The segments are
// equal while every word fits an equal share (what every screen showed
// before), else each as wide as its longest word needs, else one a row
// (Dimitris, 11 December). Greek "Εγκαταστάσεις" broke mid-word in an equal
// third of the venue page's track.
import { useState } from 'react';
import { type LayoutChangeEvent, Pressable, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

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

export type SegmentLayout = { kind: 'equal' } | { kind: 'fit'; widths: number[] } | { kind: 'stack' };

/**
 * How the segments sit in a track `inner` wide (inside its border and
 * padding), `gap` apart, with `padding` either side of each label, given
 * each label's widest word: equal shares while every word fits one; else
 * each as wide as its word, what's left shared equally; else one a row.
 */
export function segmentLayout({
  inner,
  gap,
  padding,
  widest,
}: {
  inner: number;
  gap: number;
  padding: number;
  widest: number[];
}): SegmentLayout {
  const room = inner - gap * (widest.length - 1);
  const share = room / widest.length;
  if (widest.every((word) => word <= share - 2 * padding)) return { kind: 'equal' };
  const needs = widest.map((word) => word + 2 * padding);
  const left = room - needs.reduce((sum, need) => sum + need, 0);
  if (left < 0) return { kind: 'stack' };
  return { kind: 'fit', widths: needs.map((need) => Math.floor(need + left / widest.length)) };
}

/** A label's words: it wraps between them, never inside one. */
const wordsOf = (label: string) => label.split(/\s+/).filter(Boolean);

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  onDark = false,
}: SegmentedControlProps<T>) {
  const styles = useStyles();
  const { hairline } = useTheme();
  const words = [...new Set(options.flatMap((option) => wordsOf(option.label)))];
  // What the hidden copy measured, for these words (a new language measures again).
  const measureKey = words.join('|');
  const [trackWidth, setTrackWidth] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; widths: Record<string, number> }>({ key: measureKey, widths: {} });
  const widths = measured.key === measureKey ? measured.widths : {};
  const ready = trackWidth > 0 && words.every((word) => word in widths);
  const layout: SegmentLayout = ready
    ? segmentLayout({
        inner: trackWidth - 2 * BORDER * hairline - 2 * TRACK_PADDING,
        gap: GAP,
        padding: SEGMENT_PADDING,
        widest: options.map((option) => Math.max(0, ...wordsOf(option.label).map((word) => widths[word]))),
      })
    : { kind: 'equal' };

  const onWord = (word: string) => (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setMeasured((current) => {
      const base = current.key === measureKey ? current.widths : {};
      return base[word] === width ? current : { key: measureKey, widths: { ...base, [word]: width } };
    });
  };

  return (
    // Shown once the layout is chosen, so nothing moves after.
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      style={[styles.track, onDark && styles.darkTrack, layout.kind === 'stack' && styles.stackTrack, !ready && styles.hidden]}>
      {/* The hidden copy: each word at its own width, out of the flow, never seen, read or tapped. */}
      <View
        key={measureKey}
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {words.map((word) => (
          <View key={word} style={styles.measureWord}>
            <Text testID="segmented-word" variant="callout" onLayout={onWord(word)}>
              {word}
            </Text>
          </View>
        ))}
      </View>
      {options.map((option, index) => {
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
            style={[
              styles.segment,
              layout.kind === 'equal' && styles.equal,
              layout.kind === 'fit' && { width: layout.widths[index] },
              selected && (onDark ? styles.darkSelected : styles.selected),
            ]}>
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
/** The track's border, in hairlines. */
const BORDER = 2;
const TRACK_PADDING = space.xs;
const GAP = space.xs;
const SEGMENT_PADDING = space.sm;

const useStyles = makeStyles(({ colors, hairline }) => ({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: hairline * BORDER,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: TRACK_PADDING,
    gap: GAP,
  },
  darkTrack: { backgroundColor: colors.night, borderColor: colors.night },
  // One a row: a card-round track, so the pills inside never poke out of its corners.
  stackTrack: { flexDirection: 'column', borderRadius: radius.card },
  hidden: { opacity: 0 },
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0, flexDirection: 'row', flexWrap: 'wrap' },
  measureWord: { alignSelf: 'flex-start' },
  segment: {
    minHeight: controlSize.chip,
    paddingHorizontal: SEGMENT_PADDING,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  equal: { flex: 1 },
  selected: { backgroundColor: colors.selectedFill },
  selectedLabel: { color: colors.onSelected },
  darkSelected: { backgroundColor: colors.green },
  label: { textAlign: 'center' },
}));
