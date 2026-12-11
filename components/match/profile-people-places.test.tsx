// 9A Futty Night (spec 15 section 0.2.1): on Profile, "Played venues" has
// the pitches colour and "People you play with most" the matches colour,
// each on its Soft, in light and dark. The rows stay neutral.
import { render, screen } from '@testing-library/react-native';

import { ProfilePeoplePlaces } from '@/components/match/profile-people-places';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The icon as a plain view that keeps its name and colour.
jest.mock('@/components/ui/icon-symbol', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color: string }) => <View testID={`icon-${name}`} {...({ color } as object)} />,
  };
});

describe.each([
  ['light', lightPalette],
  ['dark', darkPalette],
] as const)('%s', (appearance, palette) => {
  it('teammates are matches and venues are pitches', async () => {
    await render(
      withTheme(
        <ProfilePeoplePlaces
          teammates={{ status: 'error' }}
          venues={{ status: 'error' }}
        />,
        { appearance },
      ),
    );
    const people = screen.getByTestId('icon-person.2.fill', { includeHiddenElements: true });
    expect(people.props.color).toBe(palette.featureMatches);
    expect(flatStyle(people.parent!).backgroundColor).toBe(palette.featureMatchesSoft);
    const venues = screen.getByTestId('icon-mappin.and.ellipse', { includeHiddenElements: true });
    expect(venues.props.color).toBe(palette.featurePitches);
    expect(flatStyle(venues.parent!).backgroundColor).toBe(palette.featurePitchesSoft);
    // No status green on them.
    expect(people.props.color).not.toBe(palette.positive);
    expect(venues.props.color).not.toBe(palette.positive);
  });
});
