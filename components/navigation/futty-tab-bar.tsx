import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Fragment, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { CardButton } from '@/components/navigation/card-button';
import { MyCardSheet } from '@/components/navigation/my-card-sheet';
import { CARD_BUTTON, ICON, MIN_TOUCH, TAB_BAR_HEIGHT } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';
import { floatShadow, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { VISIBLE_TABS } from '@/lib/navigation-a11y';
import { makeStyles, useTheme } from '@/lib/theme';

/** The routes with a place on the bar, in order; the Card button sits before Rankings. */
const BAR_ROUTES: readonly string[] = VISIBLE_TABS.map((t) => t.name).filter((n) => n !== 'card');
const CARD_BEFORE = 'rankings';

/**
 * The tab bar (S2, spec 15 section 0.5; Futty Redesign 2, 04 to 06): Home,
 * Community, the Card button, Rankings and Profile, in a floating surface
 * pill 16 from the sides with a soft shadow. The active tab is a filled pill
 * (night in light mode) with its icon and its name; the other tabs are icons
 * only and keep their names for screen readers. The bar takes its own room
 * below the screens, so it never covers what a screen draws and never moves
 * when a screen scrolls. Hidden routes (play, team, leagues) never show.
 *
 * Every slot has a fixed width except the active tab, which takes the room
 * that is left (flex 1) and fills it with its pill. Nothing in the row is
 * sized by its content: an earlier version let the active tab shrink to fit,
 * and on a phone its label measured to nothing, the Card button overlapped it
 * and Profile was pushed off the bar (2 December).
 */
export function FuttyTabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [cardOpen, setCardOpen] = useState(false);
  const focusedKey = state.routes[state.index]?.key;

  const routes = BAR_ROUTES.map((name) => state.routes.find((r) => r.name === name)).filter(
    (r): r is (typeof state.routes)[number] => !!r,
  );

  function go(route: (typeof state.routes)[number]) {
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (route.key !== focusedKey && !event.defaultPrevented) navigation.navigate(route.name, route.params);
  }

  return (
    <View testID="tab-bar" style={[styles.bar, { paddingBottom: insets.bottom > 0 ? insets.bottom : space.md }]}>
      <View testID="tab-bar-row" style={styles.row}>
        {routes.map((route) => {
          const { options } = descriptors[route.key];
          const selected = route.key === focusedKey;
          const title = options.title ?? route.name;
          const testID = options.tabBarButtonTestID;
          return (
            <Fragment key={route.key}>
              {route.name === CARD_BEFORE ? (
                <View testID="tab-card-slot" style={styles.cardSlot}>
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
                style={selected ? styles.itemSelected : styles.item}>
                <View testID={testID ? `${testID}-pill` : undefined} style={[styles.pill, selected && styles.pillSelected]}>
                  {options.tabBarIcon?.({
                    focused: selected,
                    color: selected ? colors.tabSelectedInk : colors.muted,
                    size: ICON.regular,
                  })}
                  {selected ? (
                    <Text
                      variant="callout"
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                      style={styles.label}>
                      {title}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            </Fragment>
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

/** An icon-only tab: a 44 circle, its whole slot tappable (44 leaves the active name room on a 360 phone). */
export const TAB_SLOT = MIN_TOUCH;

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
  // Icon-only tabs: a fixed slot that never grows or shrinks.
  item: {
    width: TAB_SLOT,
    height: TAB_SLOT,
    flexGrow: 0,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The active tab: all the room left after the fixed slots.
  itemSelected: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: MIN_TOUCH,
    height: TAB_SLOT,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  cardSlot: { width: CARD_BUTTON, height: CARD_BUTTON, flexGrow: 0, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  pill: {
    width: TAB_SLOT,
    height: TAB_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  // The active pill fills its slot; its name shrinks a little or ends in … if it must.
  pillSelected: {
    width: undefined,
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: space.xs,
    paddingHorizontal: space.md,
    backgroundColor: colors.tabSelectedBg,
  },
  label: { color: colors.onSelected, fontFamily: fonts.body.semiBold, flexShrink: 1 },
}));
