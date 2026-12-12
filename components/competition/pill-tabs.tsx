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

export function PillTabs<T extends string>({ tabs, value, onChange, accessibilityLabel, testID }: PillTabsProps<T>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const scroll = useRef<ScrollView>(null);
  const [view, setView] = useState({ x: 0, width: 0, content: 0 });
  const places = useRef(new Map<T, { x: number; width: number }>());
  const more = view.width > 0 && view.content - (view.x + view.width) > END_SLACK;

  // A chosen tab that is partly hidden scrolls fully into view.
  useEffect(() => {
    const place = places.current.get(value);
    if (!place || view.width === 0) return;
    const left = EDGE + place.x;
    const right = EDGE + place.x + place.width;
    if (right > view.x + view.width) scroll.current?.scrollTo({ x: right + EDGE - view.width, animated: true });
    else if (left < view.x) scroll.current?.scrollTo({ x: Math.max(0, left - EDGE), animated: true });
    // Only when the choice changes: scrolling by hand never pulls it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    setView((v) => (v.x === x ? v : { ...v, x }));
  };
  const scrollOn = () => {
    const next = Math.min(view.x + view.width * 0.8, Math.max(0, view.content - view.width));
    scroll.current?.scrollTo({ x: next, animated: true });
    setView((v) => ({ ...v, x: next }));
  };

  return (
    <View style={styles.wrap}>
      <ScrollView
        ref={scroll}
        testID={testID}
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
        scrollEventThrottle={64}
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
  /** The circle chevron over the row's right end. */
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
