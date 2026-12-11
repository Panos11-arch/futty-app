import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { withTheme } from '@/components/ui/test-utils';
import { IconCircle, type CircleTone } from '@/components/venue/icon-circle';
import { darkPalette, lightPalette, type Palette } from '@/constants/futty-theme';

// The icon as a Text carrying its colour, so a test can read which token it uses.
jest.mock('@/components/ui/icon-symbol', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    IconSymbol: ({ name, color }: { name: string; color?: string }) => <Text testID={`icon-${name}`} style={{ color }} />,
  };
});

const MODES = [
  ['light', lightPalette],
  ['dark', darkPalette],
] as const satisfies readonly (readonly ['light' | 'dark', Palette])[];

async function draw(tone: CircleTone, appearance: 'light' | 'dark') {
  await render(withTheme(<IconCircle testID="circle" icon="sportscourt.fill" tone={tone} />, { appearance }));
  return {
    fill: StyleSheet.flatten(screen.getByTestId('circle', { includeHiddenElements: true }).props.style).backgroundColor,
    ink: StyleSheet.flatten(screen.getByTestId('icon-sportscourt.fill', { includeHiddenElements: true }).props.style).color,
  };
}

describe('IconCircle (Futty Night feature tones, spec 15 section 0.2.1)', () => {
  describe.each(MODES)('%s', (appearance, palette) => {
    it.each([
      ['pitches', 'featurePitches', 'featurePitchesSoft'],
      ['matches', 'featureMatches', 'featureMatchesSoft'],
      ['events', 'featureEvents', 'featureEventsSoft'],
    ] as const)('the %s tone draws its feature colour on its Soft circle', async (tone, ink, fill) => {
      expect(await draw(tone, appearance)).toEqual({ fill: palette[fill], ink: palette[ink] });
    });

    it.each([
      ['neutral', 'ink', 'fill'],
      ['positive', 'positive', 'greenSoft'],
      ['warning', 'warning', 'warningLight'],
      ['danger', 'danger', 'dangerLight'],
      ['info', 'info', 'infoLight'],
      ['night', 'green', 'night'],
    ] as const)('the %s tone is unchanged', async (tone, ink, fill) => {
      expect(await draw(tone, appearance)).toEqual({ fill: palette[fill], ink: palette[ink] });
    });
  });
});
