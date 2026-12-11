import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { QUICK_ACTIONS, QuickActions } from '@/components/home/quick-actions';
import { darkPalette, lightPalette, radius } from '@/constants/futty-theme';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});

/** Each action's feature tokens (spec 15 section 0.2.1). */
const TILES = [
  ['tab-book', 'calendar', 'featurePitches'],
  ['home-action-find-match', 'soccerball', 'featureMatches'],
  ['home-action-leagues', 'trophy.fill', 'featureLeagues'],
  ['home-action-event', 'flag.fill', 'featureEvents'],
] as const;

describe('Home quick actions (image 01)', () => {
  beforeEach(() => jest.mocked(router.push).mockClear());

  it('shows the four agreed labels, in order, as buttons', async () => {
    await render(<QuickActions />);
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([
      'Book a pitch',
      'Find a match',
      'Leagues',
      'Join an event',
    ]);
  });

  it('Book is pitches, Find a match matches, Leagues leagues and Event events', () => {
    expect(QUICK_ACTIONS.map((a) => [a.testID, a.feature])).toEqual([
      ['tab-book', 'pitches'],
      ['home-action-find-match', 'matches'],
      ['home-action-leagues', 'leagues'],
      ['home-action-event', 'events'],
    ]);
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: each tile is its feature’s Soft, a hairline in its Line, the icon in its colour, the label in ink', async (appearance, palette) => {
    await render(withTheme(<QuickActions />, { appearance }));
    for (const [testID, icon, token] of TILES) {
      const tile = screen.getByTestId(testID);
      const style = flatStyle(tile);
      expect(style.backgroundColor).toBe(palette[`${token}Soft`]);
      expect(style.borderColor).toBe(palette[`${token}Line`]);
      expect(style.borderWidth).toBeGreaterThan(0);
      expect(style.borderRadius).toBe(radius.card);
      expect(screen.getByTestId(`icon-${icon}`, { includeHiddenElements: true }).props.color).toBe(palette[token]);
      const label = QUICK_ACTIONS.find((a) => a.testID === testID)!.label;
      expect(flatStyle(screen.getByText(label)).color).toBe(palette.ink);
    }
    // Bright green is for the main action only: none on the tiles.
    for (const [testID] of TILES) {
      expect(JSON.stringify(flatStyle(screen.getByTestId(testID)))).not.toContain(palette.green);
    }
  });

  it.each([
    ['tab-book', '/book'],
    ['home-action-find-match', { pathname: '/squads', params: { view: 'players' } }],
    ['home-action-leagues', '/leagues'],
    // S10B: Join an event opens the events list.
    ['home-action-event', '/events'],
  ])('%s opens its screen once, with a light haptic', async (testID, href) => {
    jest.mocked(Haptics.impactAsync).mockClear();
    await render(<QuickActions />);
    await fireEvent.press(screen.getByTestId(testID));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(href);
    expect(Haptics.impactAsync).toHaveBeenCalled();
  });
});
