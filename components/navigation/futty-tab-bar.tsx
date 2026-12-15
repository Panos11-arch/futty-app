import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Fragment, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { CardButton } from '@/components/navigation/card-button';
import { MyCardSheet } from '@/components/navigation/my-card-sheet';
import { ICON, MIN_TOUCH, TAB_BAR_HEIGHT } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { floatShadow, hairline, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { VISIBLE_TABS } from '@/lib/navigation-a11y';
import { makeStyles, useTheme } from '@/lib/theme';

/** The routes with a place on the bar, in order; the Card button sits before Rankings. */
const BAR_ROUTES: readonly string[] = VISIBLE_TABS.map((t) => t.name).filter((n) => n !== 'card');
const CARD_BEFORE = 'rankings';

/**
 * The bar tab a route belongs to (Android retest, 14 December, item 33):
 * hidden routes opened from a Home tile or the menu light the tab their
 * screen lives under (spec 15 section 0.9). Leagues and Play's Matches are
 * Home's (Home → Leagues, Home → Find a match); Play's Teams, its default,
 * and /team are Profile's (Profile → My teams). A bar route is its own.
 */
export function barTabFor(route: { name: string; params?: object }): string {
  const segment = (route.params as { segment?: unknown } | undefined)?.segment;
  if (route.name === 'leagues') return 'index';
  if (route.name === 'play') return segment === 'matches' ? 'index' : 'profile';
  if (route.name === 'team') return 'profile';
  return route.name;
}

/**
 * The tab bar (S2, spec 15 section 0.5; Futty Redesign 2, 04 to 06): Home,
 * Community, the Card button, Rankings and Profile, in a floating surface
 * pill 16 from the sides with a soft shadow. The active tab is a filled pill
 * (night in light mode) with its icon and its name; the other tabs are icons
 * only and keep their names for screen readers. The bar takes its own room
 * below the screens, so it never covers what a screen draws and never moves
 * when a screen scrolls. Hidden routes (play, team, leagues) never show;
 * they light the tab they belong to (barTabFor).
 *
 * Five equal slots that never move (Panos, 2 December): Home, Community,
 * the Card button in the middle, Rankings, Profile. Every tab shows its icon
 * with its name under it; the active tab's icon sits in a filled capsule.
 * Nothing in the row is sized by its content, so switching tabs never
 * shifts anything. (An earlier version stretched the active tab to fit its
 * name: the other icons and the F jumped sideways on every switch, and on a
 * phone the name could measure to nothing.)
 */
export function FuttyTabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const [cardOpen, setCardOpen] = useState(false);
  const [rowWidth, setRowWidth] = useState(0);
  const [measured, setMeasured] = useState<Record<string, LineSize>>({});
  const focused = state.routes[state.index];
  const focusedKey = focused?.key;
  // The tab lit: the focused route's own, or the one a hidden route belongs to.
  const litName = focused ? barTabFor(focused) : null;

  const routes = BAR_ROUTES.map((name) => state.routes.find((r) => r.name === name)).filter(
    (r): r is (typeof state.routes)[number] => !!r,
  );

  const titleOf = (route: (typeof state.routes)[number]) => descriptors[route.key].options.title ?? route.name;
  // One size for all four names (bug 16): never per label, never per active tab.
  const fit = labelScale(
    rowWidth,
    routes.map((route) => measured[titleOf(route)]),
  );
  const labelSize = { fontSize: type.tabLabel.fontSize * fit, lineHeight: type.tabLabel.lineHeight * fit };

  function remember(title: string, line: LineSize | undefined) {
    if (!line) return;
    setMeasured((prev) =>
      prev[title]?.width === line.width && prev[title]?.height === line.height
        ? prev
        : { ...prev, [title]: { width: line.width, height: line.height } },
    );
  }

  function go(route: (typeof state.routes)[number]) {
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (route.key !== focusedKey && !event.defaultPrevented) navigation.navigate(route.name, route.params);
  }

  return (
    <View testID="tab-bar" style={[styles.bar, { paddingBottom: insets.bottom > 0 ? insets.bottom : space.md }]}>
      <View testID="tab-bar-row" style={styles.row} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
        {routes.map((route) => {
          const { options } = descriptors[route.key];
          const selected = route.name === litName;
          const title = titleOf(route);
          const testID = options.tabBarButtonTestID;
          return (
            <Fragment key={route.key}>
              {route.name === CARD_BEFORE ? (
                <View testID="tab-card-slot" style={styles.slot}>
                  <CardButton onPress={() => setCardOpen(true)} />
                </View>
              ) : null}
              <Pressable
                testID={testID}
                accessibilityRole="button"
                accessibilityLabel={options.tabBarAccessibilityLabel ?? title}
                accessibilityState={{ selected }}
                onPressIn={() => {
                  // A soft tap on iOS, as the tabs have always had.
                  if (Platform.OS === 'ios') haptic.tap();
                }}
                onPress={() => go(route)}
                onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
                style={styles.item}>
                <View testID={testID ? `${testID}-pill` : undefined} style={selected ? styles.capsuleSelected : styles.capsule}>
                  {options.tabBarIcon?.({
                    focused: selected,
                    color: selected ? colors.tabSelectedInk : colors.muted,
                    size: ICON.regular,
                  })}
                </View>
                <Text
                  variant="tabLabel"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[selected ? styles.labelSelected : styles.label, labelSize]}>
                  {title}
                </Text>
              </Pressable>
            </Fragment>
          );
        })}
      </View>
      {/* Each name once, unshrunk, in the selected (heavier) weight and always
          at the token size, so the shared size never feeds back into what is
          measured. Invisible, untouchable and skipped by screen readers. */}
      <View
        testID="tab-label-measure"
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {routes.map((route) => {
          const title = titleOf(route);
          return (
            <Text
              key={route.key}
              testID={`tab-label-measure-${route.name}`}
              variant="tabLabel"
              numberOfLines={1}
              onTextLayout={(e) => remember(title, e.nativeEvent.lines[0])}
              style={styles.labelSelected}>
              {title}
            </Text>
          );
        })}
      </View>
      <MyCardSheet
        visible={cardOpen}
        onClose={() => setCardOpen(false)}
        onOpenProfile={() => {
          const profile = state.routes.find((r) => r.name === 'profile');
          if (profile) go(profile);
        }}
      />
    </View>
  );
}

/** The capsule behind a tab's icon. */
export const CAPSULE = { width: 52, height: 30 } as const;

/** The gap between a tab's capsule and its name, and the room on each side of the name. */
const LABEL_GAP = 2;
const LABEL_INSET = 2;
/** The four tabs and the Card button. */
const SLOTS = BAR_ROUTES.length + 1;

type LineSize = { width: number; height: number };

/**
 * The one factor every tab name is drawn at (bug hunt 15 December, bug 16):
 * the largest at which the longest name fits its slot and the line fits under
 * the capsule, never above the token size. `lines` are the names measured
 * unshrunk, as drawn on the phone. Until the row and every name are measured,
 * 1.
 */
export function labelScale(rowWidth: number, lines: readonly (LineSize | undefined)[]): number {
  if (!(rowWidth > 0) || lines.length === 0) return 1;
  let widest = 0;
  let tallest = 0;
  for (const line of lines) {
    if (!line || !(line.width > 0)) return 1;
    widest = Math.max(widest, line.width);
    tallest = Math.max(tallest, line.height);
  }
  const room = (rowWidth - 2 * space.xs - 2 * hairline) / SLOTS - 2 * LABEL_INSET;
  const heightRoom = TAB_BAR_HEIGHT - 2 * hairline - CAPSULE.height - LABEL_GAP;
  const fit = Math.min(1, room / widest, tallest > 0 ? heightRoom / tallest : 1);
  return fit > 0 ? fit : 1;
}

const useStyles = makeStyles(({ colors, fonts, hairline }) => ({
  bar: {
    backgroundColor: colors.canvas,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  row: {
    height: TAB_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
    paddingHorizontal: space.xs,
    backgroundColor: colors.tabBar,
    borderColor: colors.tabBarBorder,
    borderWidth: hairline,
    borderRadius: radius.pill,
    ...floatShadow,
  },
  // Five equal slots: the four tabs and the Card button.
  item: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: MIN_TOUCH,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    gap: LABEL_GAP,
  },
  slot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsule: {
    width: CAPSULE.width,
    height: CAPSULE.height,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleSelected: {
    width: CAPSULE.width,
    height: CAPSULE.height,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tabSelectedBg,
  },
  label: { color: colors.muted, textAlign: 'center', paddingHorizontal: LABEL_INSET },
  labelSelected: { color: colors.ink, fontFamily: fonts.body.semiBold, textAlign: 'center', paddingHorizontal: LABEL_INSET },
  // Wide enough that no name wraps while it is measured.
  measure: { position: 'absolute', top: 0, left: 0, width: '400%', alignItems: 'flex-start', opacity: 0 },
}));
