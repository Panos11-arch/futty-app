// 9A Futty Night (spec 15 section 0.2.1): the five feature tones of the round
// icon, each its <name>Soft fill and its <name> icon colour, in light and
// dark. The four older tones stay as they were.
import { render, screen } from '@testing-library/react-native';

import { FeaturePill, TintCircle, type TintTone } from '@/components/home/tint-circle';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});

describe('feature tones', () => {
  it('map each feature to its three tokens', () => {
    expect(FEATURE_LOOK).toEqual({
      pitches: { ink: 'featurePitches', soft: 'featurePitchesSoft', line: 'featurePitchesLine' },
      matches: { ink: 'featureMatches', soft: 'featureMatchesSoft', line: 'featureMatchesLine' },
      leagues: { ink: 'featureLeagues', soft: 'featureLeaguesSoft', line: 'featureLeaguesLine' },
      events: { ink: 'featureEvents', soft: 'featureEventsSoft', line: 'featureEventsLine' },
      teamOfWeek: { ink: 'featureTeamOfWeek', soft: 'featureTeamOfWeekSoft', line: 'featureTeamOfWeekLine' },
    });
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: each feature circle is its Soft with the icon in its colour', async (appearance, palette) => {
    for (const [tone, look] of Object.entries(FEATURE_LOOK)) {
      const view = await render(withTheme(<TintCircle icon="soccerball" tone={tone as TintTone} />, { appearance }));
      const icon = screen.getByTestId('icon-soccerball', { includeHiddenElements: true });
      expect(icon.props.color).toBe(palette[look.ink]);
      expect(flatStyle(icon.parent!).backgroundColor).toBe(palette[look.soft]);
      await view.unmount();
    }
  });

  it.each([
    ['night', 'night', 'green'],
    ['positive', 'greenSoft', 'positive'],
    ['warning', 'warningLight', 'warning'],
    ['danger', 'dangerLight', 'danger'],
  ] as const)('the %s tone is unchanged', async (tone, fill, ink) => {
    await render(withTheme(<TintCircle icon="soccerball" tone={tone} />));
    const icon = screen.getByTestId('icon-soccerball', { includeHiddenElements: true });
    expect(icon.props.color).toBe(lightPalette[ink]);
    expect(flatStyle(icon.parent!).backgroundColor).toBe(lightPalette[fill]);
  });
});

describe('FeaturePill', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: the label in the feature colour on its Soft, read as the label', async (appearance, palette) => {
    for (const [feature, look] of Object.entries(FEATURE_LOOK)) {
      const view = await render(withTheme(<FeaturePill label="League games" feature={feature as Feature} testID="pill" />, { appearance }));
      const pill = screen.getByTestId('pill');
      expect(pill.props.accessibilityLabel).toBe('League games');
      expect(flatStyle(pill).backgroundColor).toBe(palette[look.soft]);
      expect(flatStyle(screen.getByText('League games')).color).toBe(palette[look.ink]);
      await view.unmount();
    }
  });
});
