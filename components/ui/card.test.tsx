import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { Card } from '@/components/ui/card';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette, radius } from '@/constants/futty-theme';

describe('Card', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('renders content on surface with a border and no shadow (%s)', async (appearance, palette) => {
    await render(
      withTheme(
        <Card testID="card">
          <Text>Inside</Text>
        </Card>,
        { appearance },
      ),
    );
    expect(screen.getByText('Inside')).toBeTruthy();
    const style = flatStyle(screen.getByTestId('card'));
    expect(style).toMatchObject({
      backgroundColor: palette.surface,
      borderRadius: radius.card,
      borderColor: palette.border,
    });
    expect(style.borderWidth).toBeGreaterThan(0);
    expect(style.boxShadow).toBeUndefined();
  });

  // Played venues (4 December): an edge-to-edge card's rows drew square
  // corners over its rounded ones, so it clips what it holds to its radius.
  it('clips edge-to-edge content to its rounded corners', async () => {
    await render(
      <Card testID="card" padded={false}>
        <Text>Row</Text>
      </Card>,
    );
    expect(flatStyle(screen.getByTestId('card'))).toMatchObject({ overflow: 'hidden', borderRadius: radius.card });
  });

  it('leaves a padded card unclipped', async () => {
    await render(
      <Card testID="card">
        <Text>Row</Text>
      </Card>,
    );
    expect(flatStyle(screen.getByTestId('card')).overflow).toBeUndefined();
  });

  it('shows a chosen card with a green border on a soft green fill', async () => {
    await render(
      <Card testID="card" selected>
        <Text>Pay for everyone</Text>
      </Card>,
    );
    expect(flatStyle(screen.getByTestId('card'))).toMatchObject({
      borderColor: lightPalette.green,
      backgroundColor: lightPalette.greenSoft,
    });
  });

  it('draws a night panel', async () => {
    await render(
      <Card testID="card" tone="night">
        <Text>Featured event</Text>
      </Card>,
    );
    expect(flatStyle(screen.getByTestId('card')).backgroundColor).toBe(lightPalette.night);
  });

  it('is a button when pressable', async () => {
    const onPress = jest.fn();
    await render(
      <Card accessibilityLabel="Next game" onPress={onPress}>
        <Text>Thursday 20:00</Text>
      </Card>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Next game' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // Home polish (Panos, 11 December; spec 15 section 0.2.1): a feature's card
  // keeps the surface and draws its hairline in the feature's Line.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a feature draws the hairline in its Line on surface', async (appearance, palette) => {
    for (const [feature, look] of Object.entries(FEATURE_LOOK)) {
      const view = await render(
        withTheme(
          <Card testID="card" feature={feature as Feature}>
            <Text>Inside</Text>
          </Card>,
          { appearance },
        ),
      );
      const style = flatStyle(screen.getByTestId('card'));
      expect(style).toMatchObject({ backgroundColor: palette.surface, borderColor: palette[look.line] });
      expect(style.borderWidth).toBeGreaterThan(0);
      await view.unmount();
    }
  });

  it('a pressable feature card keeps the Line border', async () => {
    await render(
      withTheme(
        <Card testID="card" feature="pitches" onPress={() => {}} accessibilityLabel="Next game">
          <Text>Inside</Text>
        </Card>,
      ),
    );
    expect(flatStyle(screen.getByTestId('card')).borderColor).toBe(lightPalette.featurePitchesLine);
  });
});
