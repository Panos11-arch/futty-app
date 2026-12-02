// S2 (spec 15 section 0.5) and R0 (Futty Redesign 2, 04 to 06): the bar at
// the bottom of every tab: Home, Community, the Card button, Rankings,
// Profile. A floating surface pill 16 from the sides with a soft shadow; the
// active tab is a night pill with its green icon and its label, the others
// are icons only.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { Modal, View } from 'react-native';

import { FuttyTabBar, TAB_SLOT } from '@/components/navigation/futty-tab-bar';
import { CARD_BUTTON, ICON, MIN_TOUCH, TAB_BAR_HEIGHT } from '@/components/ui/foundation';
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

function props(focused = 0) {
  const routes = ROUTES.map(([name]) => ({ key: `${name}-key`, name, params: undefined }));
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
    // In tree order.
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

  it('every tab is at least 44 points and labelled for screen readers', async () => {
    await draw();
    for (const id of ['tab-home', 'tab-community', 'tab-rankings', 'tab-profile']) {
      const item = screen.getByTestId(id);
      expect(item.props.accessibilityLabel).toMatch(/, tab$/);
      const st = flatStyle(item);
      expect(Number(st.height ?? st.minHeight)).toBeGreaterThanOrEqual(MIN_TOUCH);
      expect(Number(st.width ?? st.minWidth)).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
  });

  it('only the active tab shows its name; the others are icons with their names for screen readers', async () => {
    await draw(props(1));
    expect(screen.getByText('Community')).toBeTruthy();
    for (const [name, title] of [
      ['index', 'Home'],
      ['rankings', 'Rankings'],
      ['profile', 'Profile'],
    ]) {
      expect(screen.queryByText(title)).toBeNull();
      expect(screen.getByTestId(`icon-${name}`)).toBeTruthy();
      expect(screen.getByLabelText(`${title}, tab`)).toBeTruthy();
    }
  });
});

describe('the active tab', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a filled pill on the active tab only, its icon and label in the selected colours', async (appearance, palette) => {
    await draw(props(1), appearance);
    expect(flatStyle(screen.getByTestId('tab-community-pill'))).toMatchObject({
      backgroundColor: palette.tabSelectedBg,
      borderRadius: radius.pill,
    });
    expect(flatStyle(screen.getByText('Community')).color).toBe(palette.onSelected);
    expect(screen.getByTestId('icon-community').props.accessibilityHint).toBe(palette.tabSelectedInk);
    expect(screen.getByTestId('tab-community').props.accessibilityState).toMatchObject({ selected: true });
    for (const other of ['home', 'rankings', 'profile']) {
      expect(flatStyle(screen.getByTestId(`tab-${other}-pill`)).backgroundColor).toBeUndefined();
      expect(screen.getByTestId(`tab-${other}`).props.accessibilityState).toMatchObject({ selected: false });
    }
    expect(screen.getByTestId('icon-index').props.accessibilityHint).toBe(palette.muted);
  });

  it('light mode: a night pill with the green icon and white label', () => {
    expect(lightPalette.tabSelectedBg).toBe(lightPalette.night);
    expect(lightPalette.tabSelectedInk).toBe(lightPalette.green);
    expect(lightPalette.onSelected).toBe(lightPalette.onNight);
  });

  it('marks no tab while a hidden route (Play) is showing, and shows no label', async () => {
    await draw(props(6));
    for (const id of ['home', 'community', 'rankings', 'profile']) {
      expect(flatStyle(screen.getByTestId(`tab-${id}-pill`)).backgroundColor).toBeUndefined();
    }
    for (const title of ['Home', 'Community', 'Rankings', 'Profile']) expect(screen.queryByText(title)).toBeNull();
  });
});

// 2 December, on a phone: the active tab shrank to fit, its label measured to
// nothing, the Card button overlapped it and Profile was pushed off the bar.
// Jest has no layout engine, so these pin the rule that prevents it: every
// slot has a fixed width except the active tab, which takes what is left.
describe('the row never depends on content size', () => {
  it.each([0, 1, 2, 3])('with tab %i active: icon tabs are fixed 44 slots that never grow or shrink', async (active) => {
    await draw(props(active));
    const ids = ['tab-home', 'tab-community', 'tab-rankings', 'tab-profile'];
    ids.forEach((id, i) => {
      const st = flatStyle(screen.getByTestId(id));
      if (i === active) return;
      expect(st).toMatchObject({ width: TAB_SLOT, flexGrow: 0, flexShrink: 0 });
      expect(flatStyle(screen.getByTestId(`${id}-pill`))).toMatchObject({ width: TAB_SLOT, height: TAB_SLOT });
    });
  });

  it.each([0, 1, 2, 3])('with tab %i active: the active tab takes the room left and its pill fills it', async (active) => {
    await draw(props(active));
    const id = ['tab-home', 'tab-community', 'tab-rankings', 'tab-profile'][active];
    expect(flatStyle(screen.getByTestId(id))).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 0 });
    const pill = flatStyle(screen.getByTestId(`${id}-pill`));
    expect(pill.alignSelf).toBe('stretch');
    expect(pill.width).toBeUndefined();
  });

  it('the Card slot is a fixed 56 that never grows or shrinks', async () => {
    await draw(props(1));
    expect(flatStyle(screen.getByTestId('tab-card-slot'))).toMatchObject({ width: CARD_BUTTON, flexGrow: 0, flexShrink: 0 });
  });

  it.each([360, 375, 393, 440])('on a %ipt phone the fixed slots leave the active tab at least 44', async (width) => {
    await draw(props(1));
    const bar = flatStyle(screen.getByTestId('tab-bar'));
    const row = flatStyle(screen.getByTestId('tab-bar-row'));
    const left =
      width - 2 * Number(bar.paddingHorizontal) - 2 * Number(row.paddingHorizontal) - 2 * Number(row.borderWidth ?? 0) -
      CARD_BUTTON - 3 * TAB_SLOT - 4 * Number(row.gap);
    expect(left).toBeGreaterThanOrEqual(MIN_TOUCH);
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

  it('the Card button stays the centre circle, level with the tabs and inside the pill', async () => {
    await draw(props(), 'light', 1.3);
    const row = flatStyle(screen.getByTestId('tab-bar-row'));
    expect(row.height).toBe(TAB_BAR_HEIGHT);
    expect(row.alignItems).toBe('center');
    expect(CARD_BUTTON).toBeLessThanOrEqual(TAB_BAR_HEIGHT);
    expect(flatStyle(screen.getByTestId('tab-card-slot')).width).toBeGreaterThanOrEqual(CARD_BUTTON);
    const card = flatStyle(screen.getByTestId('tab-card'));
    expect(card.position).not.toBe('absolute');
    expect(card.marginTop ?? 0).toBe(0);
    expect(card.transform).toBeUndefined();
  });
});

// Every active label fits beside the three icon tabs and the Card button on
// every phone, measured with the font's own widths (tests/font-metrics.ts).
// A label can still shrink a little (adjustsFontSizeToFit) but is never cut.
describe('the active label fits', () => {
  /** Narrowest Android (360), iPhone SE (375), iPhone 16 (393), Pro Max (440). */
  const PHONES = [360, 375, 393, 440];
  const TABS = [
    [0, 'Home'],
    [1, 'Community'],
    [2, 'Rankings'],
    [3, 'Profile'],
  ] as const;
  const FONTS = [
    ['the default font', {}],
    ['Bold text', { boldText: true }],
    ['the dyslexia-friendly font', { dyslexiaFont: true }],
  ] as const;
  const CASES = PHONES.flatMap((w) => FONTS.map(([name, more]) => [w, name, more] as const));

  it.each(CASES)('on a %ipt-wide phone, in %s', async (width, _name, more) => {
    const tooWide: string[] = [];
    for (const [index, label] of TABS) {
      await draw(props(index), 'light', undefined, more);
      const bar = flatStyle(screen.getByTestId('tab-bar'));
      const row = flatStyle(screen.getByTestId('tab-bar-row'));
      const pill = flatStyle(screen.getByTestId(`tab-${label.toLowerCase()}-pill`));
      const text = screen.getByText(label);
      const gap = Number(row.gap ?? 0);
      const room =
        width -
        2 * Number(bar.paddingHorizontal) -
        2 * Number(row.paddingHorizontal ?? 0) -
        Number(flatStyle(screen.getByTestId('tab-card-slot')).width) -
        3 * TAB_SLOT -
        4 * gap;
      const style = flatStyle(text);
      const drawn =
        textWidth(label, String(style.fontFamily), Number(style.fontSize)) +
        ICON.regular +
        Number(pill.gap ?? 0) +
        2 * Number(pill.paddingHorizontal ?? 0);
      // At most the shrink the label allows.
      const allowed = room / Number(text.props.minimumFontScale ?? 1);
      if (drawn > room && drawn > allowed) tooWide.push(`${label}: ${drawn.toFixed(1)} > ${room.toFixed(1)}`);
      if (drawn > room) expect(text.props.adjustsFontSizeToFit).toBe(true);
    }
    expect(tooWide).toEqual([]);
  });

  it('the default font fits without shrinking on every phone', async () => {
    for (const [index, label] of TABS) {
      await draw(props(index));
      const style = flatStyle(screen.getByText(label));
      const pill = flatStyle(screen.getByTestId(`tab-${label.toLowerCase()}-pill`));
      const row = flatStyle(screen.getByTestId('tab-bar-row'));
      const drawn =
        textWidth(label, String(style.fontFamily), Number(style.fontSize)) + ICON.regular + Number(pill.gap) + 2 * Number(pill.paddingHorizontal);
      const room = 360 - 2 * space.lg - 2 * Number(row.paddingHorizontal) - Number(flatStyle(screen.getByTestId('tab-card-slot')).width) - 3 * TAB_SLOT - 4 * Number(row.gap);
      expect(drawn).toBeLessThanOrEqual(room);
    }
  });

  it('the label stays on one line and may shrink a little at large text sizes, never cut', async () => {
    await draw(props(1), 'light', 1.3);
    const text = screen.getByText('Community');
    expect(text.props.numberOfLines).toBe(1);
    expect(text.props.adjustsFontSizeToFit).toBe(true);
    expect(text.props.minimumFontScale).toBeGreaterThanOrEqual(0.7);
  });
});
