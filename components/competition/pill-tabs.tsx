// A row of tab pills that scrolls sideways (Futty Redesign 2, R4b): the
// competition page's Overview | Matches | Standings | … tabs. The same look
// as components/ui SegmentedControl (a surface pill track, the selected tab
// filled), which can't scroll. Each slot is as wide as its own label at the
// current text size and selecting only changes colours, so nothing moves.
// Labels stay on one line and are never cut: the row scrolls instead.
//
// Android bug hunt 12 Dec (bug 15): the row was cut off with no hint that it
// scrolls. While tabs are hidden past the right edge, a 44 pt circle chevron
// lies over the row's end (absolute, so nothing moves); a tap scrolls on and
// it hides at the end. Choosing a tab scrolls it fully into view.
// Android re-check (12 December): it stayed at the end over the last tab;
// the offset where a scroll stops now counts, within a few points.
// Android retest (14 December): at the start of the row the arrow lay over
// the 4th tab's label. While the tabs don't fit, the arrow has its own slot
// at the row's right end and the scrolling part ends before it, so no tab is
// ever under it (my call). The slot depends only on whether the tabs fit
// (text size), never on where the row is scrolled: at the end the arrow
// hides and its slot stays, so nothing moves.
// Bug hunt 15 Dec (bug 8): on a league (a small overflow) choosing the last
// tab left the row a few points short of its end, so the arrow stayed and a
// tap seemed to do nothing. A chosen tab near the end scrolls all the way,
// and every scroll the app makes is kept as where the row is.
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

export type PillTab<T extends string> = {
  value: T;
  label: string;
  /** What VoiceOver reads when it differs from the label ("Player stats, Premium"). */
  accessibilityLabel?: string;
  icon?: IconSymbolName;
  testID?: string;
};

export type PillTabsProps<T extends string> = {
  tabs: PillTab<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  testID?: string;
};

/** The row's own padding, either side of the track. */
const EDGE = space.lg;
/** Android re-check (12 December): Android rounds the scroll offset, so the end
 *  is reached within this much. */
const END_SLACK = space.xs;
/** The arrow's slot: its circle with space.sm either side. */
const SLOT = controlSize.circle.md + space.sm * 2;

export function PillTabs<T extends string>({ tabs, value, onChange, accessibilityLabel, testID }: PillTabsProps<T>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const scroll = useRef<ScrollView>(null);
  const [view, setView] = useState({ x: 0, width: 0, content: 0 });
  /** The whole row's width, the arrow's slot included. */
  const [rowWidth, setRowWidth] = useState(0);
  const overflow = rowWidth > 0 && view.content - rowWidth > END_SLACK;
  const places = useRef(new Map<T, { x: number; width: number }>());
  const more = overflow && view.width > 0 && view.content - (view.x + view.width) > END_SLACK;

  /** Scrolls to x and keeps it as where the row is: Android may send no
   *  scroll event for a scroll the app makes (bug hunt 15 Dec, bug 8). */
  const scrollToX = (x: number) => {
    scroll.current?.scrollTo({ x, animated: true });
    setView((v) => (v.x === x ? v : { ...v, x }));
  };

  // A chosen tab that is partly hidden scrolls fully into view. Bug hunt 15
  // Dec, bug 8: near the end it goes all the way, so the track's own padding
  // and border aren't left hidden with the arrow still showing.
  useEffect(() => {
    const place = places.current.get(value);
    if (!place || view.width === 0) return;
    const end = Math.max(0, view.content - view.width);
    const left = EDGE + place.x;
    const right = EDGE + place.x + place.width;
    if (right > view.x + view.width) {
      const target = right + EDGE - view.width;
      scrollToX(end - target < EDGE ? end : Math.min(target, end));
    } else if (left < view.x) scrollToX(Math.max(0, left - EDGE));
    // Only when the choice changes: scrolling by hand never pulls it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    setView((v) => (v.x === x ? v : { ...v, x }));
  };
  const scrollOn = () => scrollToX(Math.min(view.x + view.width * 0.8, Math.max(0, view.content - view.width)));

  return (
    <View
      testID={`${testID ?? 'pill-tabs'}-row`}
      style={styles.wrap}
      onLayout={(e: LayoutChangeEvent) => {
        const width = e.nativeEvent.layout.width;
        setRowWidth((w) => (w === width ? w : width));
      }}>
      <ScrollView
        ref={scroll}
        testID={testID}
        style={overflow ? styles.beforeSlot : undefined}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        onLayout={(e: LayoutChangeEvent) => {
          const width = e.nativeEvent.layout.width;
          setView((v) => (v.width === width ? v : { ...v, width }));
        }}
        onContentSizeChange={(content: number) => setView((v) => (v.content === content ? v : { ...v, content }))}
        onScroll={onScroll}
        // Android re-check (12 December): the offset where a fling, a drag or the
        // animated scroll stops counts, so the arrow hides at the end.
        onMomentumScrollEnd={onScroll}
        onScrollEndDrag={onScroll}
        // Every frame, so a slow drag is followed too (bug hunt 15 Dec, bug 8).
        scrollEventThrottle={16}
        contentContainerStyle={styles.content}>
        <View style={styles.track}>
          {tabs.map((tab) => {
            const selected = tab.value === value;
            return (
              <Pressable
                key={tab.value}
                testID={tab.testID}
                accessibilityRole="tab"
                accessibilityLabel={tab.accessibilityLabel ?? tab.label}
                accessibilityState={{ selected }}
                hitSlop={SLOP}
                onLayout={(e: LayoutChangeEvent) => {
                  const { x, width } = e.nativeEvent.layout;
                  places.current.set(tab.value, { x, width });
                }}
                onPress={() => {
                  if (!selected) onChange(tab.value);
                }}
                style={[styles.tab, selected && styles.selected]}>
                <Text variant="callout" tone="muted" style={selected ? styles.selectedLabel : undefined}>
                  {tab.label}
                </Text>
                {tab.icon ? <IconSymbol name={tab.icon} size={ICON.small} color={selected ? colors.onSelected : colors.muted} /> : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {more ? (
        <Pressable
          testID={`${testID ?? 'pill-tabs'}-more`}
          accessibilityRole="button"
          accessibilityLabel={t('leagues.pageTabs.more')}
          onPress={scrollOn}
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Tabs are chip height; the track's padding and this slop make the hit area 44. */
const SLOP = { top: (MIN_TOUCH - controlSize.chip) / 2, bottom: (MIN_TOUCH - controlSize.chip) / 2 };

const useStyles = makeStyles(({ colors, hairline }) => ({
  wrap: { justifyContent: 'center' },
  content: { paddingHorizontal: EDGE },
  track: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: space.xs,
    gap: space.xs,
  },
  tab: {
    flexDirection: 'row',
    gap: space.xs,
    minHeight: controlSize.chip,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: colors.selectedFill },
  selectedLabel: { color: colors.onSelected },
  /** The scrolling part ends where the arrow's slot starts. */
  beforeSlot: { marginRight: SLOT },
  /** The circle chevron, in its slot at the row's right end. */
  more: {
    position: 'absolute',
    right: space.sm,
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
}));
