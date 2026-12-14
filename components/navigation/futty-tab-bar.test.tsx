// S2 (spec 15 section 0.5), R0 (Futty Redesign 2) and Panos, 2 December: the
// bar at the bottom of every tab: Home, Community, the Card button, Rankings,
// Profile, in a floating surface pill 16 from the sides with a soft shadow.
// Five equal slots that never move; every tab shows its icon with its name
// under it, and the active tab's icon sits in a filled capsule.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Modal, View } from 'react-native';

import { CAPSULE, FuttyTabBar } from '@/components/navigation/futty-tab-bar';
import { CARD_BUTTON, MIN_TOUCH, TAB_BAR_HEIGHT } from '@/components/ui/foundation';
import { flatStyle, loadWithFile, withTheme } from '@/components/ui/test-utils';
import { darkPalette, floatShadow, lightPalette, radius, space } from '@/constants/futty-theme';
import { textWidth } from '@/tests/font-metrics';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The Card button's Premium read (lib/premium-player-store.ts): a Basic player.
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: false }, reload: jest.fn() }),
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// The Card button's sheet (S19): the card and its QR.
jest.mock('react-native-qrcode-svg', () => () => null);
jest.mock('@/lib/player-card', () => ({
  ...jest.requireActual('@/lib/player-card'),
  fetchMyPlayerCard: () =>
    Promise.resolve({
      status: 'ready',
      card: {
        username: 'dimi',
        full_name: 'Dimi Card',
        avatar_style: 'initials',
        avatar_kit_colour: null,
        avatar_number: null,
        avatar_illustration: null,
        level: null,
        position: null,
        preferred_foot: null,
        favourite_player: null,
        member_since: null,
        teams: [],
        team_count: 0,
        show_qr: true,
      },
    }),
}));

loadWithFile(Image, Modal);

const ROUTES: [name: string, title: string, testID: string | undefined][] = [
  ['index', 'Home', 'tab-home'],
  ['community', 'Community', 'tab-community'],
  ['rankings', 'Rankings', 'tab-rankings'],
  ['profile', 'Profile', 'tab-profile'],
  // Hidden routes: in the navigator, never on the bar.
  ['team', 'Team', undefined],
  ['leagues', 'Leagues', undefined],
  ['play', 'Play', undefined],
];

function props(focused = 0, focusedParams?: Record<string, string>) {
  const routes = ROUTES.map(([name], i) => ({ key: `${name}-key`, name, params: i === focused ? focusedParams : undefined }));
  const descriptors = Object.fromEntries(
    ROUTES.map(([name, title, testID]) => [
      `${name}-key`,
      {
        options: {
          title,
          tabBarButtonTestID: testID,
          tabBarAccessibilityLabel: `${title}, tab`,
          // The icon reports the colour it was drawn in, so tests can read it.
          tabBarIcon: ({ color }: { color: string }) => <View testID={`icon-${name}`} accessibilityHint={color} />,
        },
      },
    ]),
  );
  const navigation = {
    emit: jest.fn((_event: { type: string; target: string }) => ({ defaultPrevented: false })),
    navigate: jest.fn(),
  };
  const state = { index: focused, routes, key: 'tabs', routeNames: routes.map((r) => r.name), type: 'tab', stale: false, history: [] };
  return {
    state,
    descriptors,
    navigation,
    insets: { top: 0, right: 0, bottom: 34, left: 0 },
  } as unknown as Parameters<typeof FuttyTabBar>[0] & { navigation: typeof navigation };
}

async function draw(
  p = props(),
  appearance: 'light' | 'dark' = 'light',
  textScale?: number,
  more: { boldText?: boolean; dyslexiaFont?: boolean } = {},
) {
  await render(withTheme(<FuttyTabBar {...p} />, { appearance, ...(textScale ? { textScale } : {}), ...more }));
  return p;
}

const BAR_IDS = ['tab-home', 'tab-community', 'tab-card', 'tab-rankings', 'tab-profile'];

describe('items', () => {
  it('shows Home, Community, the Card button, Rankings and Profile, in that order', async () => {
    await draw();
    const ids = screen.getAllByTestId(/^tab-(home|community|card|rankings|profile)$/).map((n) => n.props.testID);
    expect(ids).toEqual(BAR_IDS);
  });

  it('never shows the hidden routes (play, team, leagues) or the old Book tab', async () => {
    await draw();
    for (const label of ['Play', 'Team', 'Leagues', 'Book']) expect(screen.queryByText(label)).toBeNull();
    expect(screen.queryByTestId('icon-play')).toBeNull();
  });

  it('the Card button has no label', async () => {
    await draw();
    expect(screen.queryByText('My card')).toBeNull();
    expect(screen.getByTestId('tab-card')).toBeTruthy();
  });

  it('every tab shows its icon and its name, on one line, and is labelled for screen readers', async () => {
    await draw(props(1));
    for (const [name, title] of [
      ['index', 'Home'],
      ['community', 'Community'],
      ['rankings', 'Rankings'],
      ['profile', 'Profile'],
    ]) {
      expect(screen.getByTestId(`icon-${name}`)).toBeTruthy();
      const text = screen.getByText(title);
      expect(text.props.numberOfLines).toBe(1);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
      expect(screen.getByLabelText(`${title}, tab`)).toBeTruthy();
    }
  });

  it('every tab is at least 44 high', async () => {
    await draw();
    for (const id of ['tab-home', 'tab-community', 'tab-rankings', 'tab-profile']) {
      expect(flatStyle(screen.getByTestId(id)).minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
  });
});

describe('the active tab', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: only the active icon sits in a filled capsule; its name is bold ink, the others muted', async (appearance, palette) => {
    await draw(props(1), appearance);
    expect(flatStyle(screen.getByTestId('tab-community-pill'))).toMatchObject({
      backgroundColor: palette.tabSelectedBg,
      borderRadius: radius.pill,
      width: CAPSULE.width,
      height: CAPSULE.height,
    });
    expect(screen.getByTestId('icon-community').props.accessibilityHint).toBe(palette.tabSelectedInk);
    expect(flatStyle(screen.getByText('Community')).color).toBe(palette.ink);
    expect(screen.getByTestId('tab-community').props.accessibilityState).toMatchObject({ selected: true });
    for (const [id, name, title] of [
      ['home', 'index', 'Home'],
      ['rankings', 'rankings', 'Rankings'],
      ['profile', 'profile', 'Profile'],
    ]) {
      expect(flatStyle(screen.getByTestId(`tab-${id}-pill`)).backgroundColor).toBeUndefined();
      expect(screen.getByTestId(`tab-${id}`).props.accessibilityState).toMatchObject({ selected: false });
      expect(screen.getByTestId(`icon-${name}`).props.accessibilityHint).toBe(palette.muted);
      expect(flatStyle(screen.getByText(title)).color).toBe(palette.muted);
    }
  });

  it('light mode: a night capsule with the green icon', () => {
    expect(lightPalette.tabSelectedBg).toBe(lightPalette.night);
    expect(lightPalette.tabSelectedInk).toBe(lightPalette.green);
  });

  // Android retest, 14 December (item 33): a screen opened from a Home tile
  // or the menu lit no tab. A hidden route now lights the tab it belongs to
  // (spec 15 section 0.9): Leagues and Play's Matches are under Home; Play's
  // Teams (its default) and /team are Profile → My teams.
  const lit = () =>
    ['home', 'community', 'rankings', 'profile'].filter(
      (id) => flatStyle(screen.getByTestId(`tab-${id}-pill`)).backgroundColor === lightPalette.tabSelectedBg,
    );

  it.each([
    ['Leagues', 5, undefined, 'home'],
    ['Play, Matches', 6, { segment: 'matches' }, 'home'],
    ['Play, Teams', 6, { segment: 'teams' }, 'profile'],
    ['Play, no segment (Teams)', 6, undefined, 'profile'],
    ['Team', 4, undefined, 'profile'],
  ] as const)('%s lights the tab it belongs to, and only that one', async (_name, index, params, tab) => {
    await draw(props(index, params));
    expect(lit()).toEqual([tab]);
    expect(screen.getByTestId(`tab-${tab}`).props.accessibilityState).toEqual({ selected: true });
  });

  it('a tab still opens its own screen from a hidden route it lights', async () => {
    const p = await draw(props(5));
    await fireEvent.press(screen.getByTestId('tab-home'));
    expect(p.navigation.navigate).toHaveBeenCalledWith('index', undefined);
  });
});

// 2 December, on a phone: when the active tab stretched to fit its name, the
// other icons and the F jumped sideways on every switch. Jest has no layout
// engine, so these pin the rule that prevents it: five equal slots whose
// sizes never depend on which tab is active or on any name's length.
describe('nothing moves when the tab changes', () => {
  const SLOTS = ['tab-home', 'tab-community', 'tab-card-slot', 'tab-rankings', 'tab-profile'];

  it.each([0, 1, 2, 3])('with tab %i active, all five slots are equal (flex 1, basis 0)', async (active) => {
    await draw(props(active));
    for (const id of SLOTS) {
      expect(flatStyle(screen.getByTestId(id))).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 0 });
      expect(flatStyle(screen.getByTestId(id)).width).toBeUndefined();
    }
  });

  it('every slot and every capsule has the same size whichever tab is active', async () => {
    const sizes = (s: ReturnType<typeof flatStyle>) => ({ flexGrow: s.flexGrow, flexBasis: s.flexBasis, width: s.width, height: s.height });
    const seen: string[] = [];
    for (const active of [0, 1, 2, 3]) {
      await draw(props(active));
      seen.push(
        JSON.stringify([
          ...SLOTS.map((id) => sizes(flatStyle(screen.getByTestId(id)))),
          ...['home', 'community', 'rankings', 'profile'].map((id) => sizes(flatStyle(screen.getByTestId(`tab-${id}-pill`)))),
        ]),
      );
    }
    expect(new Set(seen).size).toBe(1);
  });

  it('the Card button sits in the middle slot, level with the tabs and inside the pill', async () => {
    await draw(props(), 'light', 1.3);
    const ids = screen.getAllByTestId(/^tab-(home|community|card-slot|rankings|profile)$/).map((n) => n.props.testID);
    expect(ids.indexOf('tab-card-slot')).toBe(2);
    const row = flatStyle(screen.getByTestId('tab-bar-row'));
    expect(row.height).toBe(TAB_BAR_HEIGHT);
    expect(row.alignItems).toBe('center');
    expect(CARD_BUTTON).toBeLessThanOrEqual(TAB_BAR_HEIGHT);
    const card = flatStyle(screen.getByTestId('tab-card'));
    expect(card.position).not.toBe('absolute');
    expect(card.marginTop ?? 0).toBe(0);
    expect(card.transform).toBeUndefined();
  });
});

// Every name fits its fifth of the bar on every phone, measured with the
// font's own widths (tests/font-metrics.ts). A name may shrink a little
// (adjustsFontSizeToFit, down to 0.8) but is never cut.
describe('every name fits its slot', () => {
  /** Narrowest Android (360), iPhone SE (375), iPhone 16 (393), Pro Max (440). */
  const PHONES = [360, 375, 393, 440];
  const FONTS = [
    ['the default font', {}],
    ['Bold text', { boldText: true }],
    ['the dyslexia-friendly font', { dyslexiaFont: true }],
  ] as const;
  const CASES = PHONES.flatMap((w) => FONTS.map(([name, more]) => [w, name, more] as const));

  function slotWidth(width: number) {
    const bar = flatStyle(screen.getByTestId('tab-bar'));
    const row = flatStyle(screen.getByTestId('tab-bar-row'));
    const inner = width - 2 * Number(bar.paddingHorizontal) - 2 * Number(row.paddingHorizontal ?? 0) - 2 * Number(row.borderWidth ?? 0);
    return inner / 5;
  }

  it.each(CASES)('on a %ipt-wide phone, in %s', async (width, _name, more) => {
    const tooWide: string[] = [];
    for (const active of [0, 1, 2, 3]) {
      await draw(props(active), 'light', undefined, more);
      const room = slotWidth(width);
      expect(room).toBeGreaterThanOrEqual(Math.max(CARD_BUTTON, CAPSULE.width, MIN_TOUCH));
      for (const title of ['Home', 'Community', 'Rankings', 'Profile']) {
        const text = screen.getByText(title);
        const style = flatStyle(text);
        const drawn = textWidth(title, String(style.fontFamily), Number(style.fontSize)) + 2 * Number(style.paddingHorizontal ?? 0);
        if (drawn > room / Number(text.props.minimumFontScale ?? 1)) tooWide.push(`${title}: ${drawn.toFixed(1)} > ${room.toFixed(1)}`);
      }
    }
    expect(tooWide).toEqual([]);
  });

  it('in the default font every name fits without shrinking on a 393pt phone', async () => {
    for (const active of [0, 1, 2, 3]) {
      await draw(props(active));
      const room = slotWidth(393);
      for (const title of ['Home', 'Community', 'Rankings', 'Profile']) {
        const style = flatStyle(screen.getByText(title));
        expect(textWidth(title, String(style.fontFamily), Number(style.fontSize)) + 2 * Number(style.paddingHorizontal ?? 0)).toBeLessThanOrEqual(room);
      }
    }
  });
});

describe('tapping', () => {
  it.each([
    ['tab-community', 'community'],
    ['tab-rankings', 'rankings'],
    ['tab-profile', 'profile'],
  ])('%s goes to %s', async (id, name) => {
    const p = await draw(props(0));
    await fireEvent.press(screen.getByTestId(id));
    expect(p.navigation.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'tabPress', target: `${name}-key` }));
    expect(p.navigation.navigate).toHaveBeenCalledWith(name, undefined);
  });

  it('pressing the tab already showing does not navigate again', async () => {
    const p = await draw(props(0));
    await fireEvent.press(screen.getByTestId('tab-home'));
    expect(p.navigation.navigate).not.toHaveBeenCalled();
  });

  it('respects a screen that prevents the tab press', async () => {
    const p = props(0);
    p.navigation.emit.mockReturnValue({ defaultPrevented: true });
    await draw(p);
    await fireEvent.press(screen.getByTestId('tab-profile'));
    expect(p.navigation.navigate).not.toHaveBeenCalled();
  });

  it('a long press is passed on to the screen', async () => {
    const p = await draw(props(0));
    await fireEvent(screen.getByTestId('tab-rankings'), 'longPress');
    expect(p.navigation.emit).toHaveBeenCalledWith({ type: 'tabLongPress', target: 'rankings-key' });
  });

  it('the Card button opens the player card (S19); its avatar and name go to Profile', async () => {
    const p = await draw(props(0));
    expect(screen.queryByTestId('my-card-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('tab-card'));
    expect(screen.getByTestId('my-card-sheet')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('my-card-open-profile'));
    expect(p.navigation.navigate).toHaveBeenCalledWith('profile', undefined);
  });
});

describe('the floating pill', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a surface pill 16 from the sides, with the soft shadow, on the canvas', async (appearance, palette) => {
    await draw(props(), appearance);
    expect(flatStyle(screen.getByTestId('tab-bar'))).toMatchObject({
      backgroundColor: palette.canvas,
      paddingHorizontal: space.lg,
    });
    expect(flatStyle(screen.getByTestId('tab-bar-row'))).toMatchObject({
      height: TAB_BAR_HEIGHT,
      backgroundColor: palette.tabBar,
      borderColor: palette.tabBarBorder,
      borderRadius: radius.pill,
      boxShadow: floatShadow.boxShadow,
    });
  });

  it('sits above the home indicator', async () => {
    await draw();
    expect(flatStyle(screen.getByTestId('tab-bar')).paddingBottom).toBe(34);
  });

  it('keeps a gap under the pill on phones without a home indicator', async () => {
    const p = props();
    (p as { insets: { bottom: number } }).insets.bottom = 0;
    await draw(p);
    expect(flatStyle(screen.getByTestId('tab-bar')).paddingBottom).toBe(space.md);
  });

  // Screens keep their bottom inset: the bar takes its own room below them,
  // so nothing a screen draws is ever hidden behind it.
  it('is laid out in the normal flow below the screen, never over it', async () => {
    await draw();
    const bar = flatStyle(screen.getByTestId('tab-bar'));
    expect(bar.position).not.toBe('absolute');
    expect(bar.transform).toBeUndefined();
  });
});
