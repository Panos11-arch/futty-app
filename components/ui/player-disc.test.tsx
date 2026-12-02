import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { PlayerDisc, playerDiscSize } from '@/components/ui/player-disc';
import { fontFamilies, lightPalette, pitchDisc } from '@/constants/futty-theme';
import { avatarKit } from '@/lib/avatar';
import { TestThemeProvider } from '@/lib/theme';

jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, { ...props, testID: 'svg-path' }),
    Circle: (props: object) => React.createElement(View, props),
    SvgXml: (props: object) => React.createElement(View, { ...props, testID: 'svg-xml' }),
  };
});

const fill = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).backgroundColor;

describe('PlayerDisc', () => {
  it('sizes for 5- to 11-a-side: smaller as the line-up grows', () => {
    const sizes = ([5, 6, 7, 8, 9, 10, 11] as const).map(playerDiscSize);
    expect(sizes).toEqual([64, 60, 56, 52, 48, 46, 44]);
    for (let i = 1; i < sizes.length; i += 1) expect(sizes[i]).toBeLessThan(sizes[i - 1]);
  });

  it('a Futty avatar, the short name underneath, nothing in the corners', async () => {
    const kit = avatarKit({ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 9 });
    expect(kit).not.toBeNull();
    await render(<PlayerDisc name="Pierides" players={7} avatar={kit} testID="d" />);
    expect(screen.getByText('Pierides')).toBeTruthy();
    expect(screen.queryByTestId('d-rating')).toBeNull();
    expect(screen.queryByTestId('d-badge')).toBeNull();
    expect(screen.queryByLabelText(/^Flag of/)).toBeNull();
    expect(screen.getByTestId('d').props.accessibilityLabel).toBe('Pierides');
    expect(screen.getByText('9')).toBeTruthy();
  });

  it('no avatar but a country: the flag filling the circle, with a plain silhouette over it', async () => {
    await render(<PlayerDisc name="Kane" players={11} flag="ENG" />);
    expect(screen.getByLabelText('Flag of England')).toBeTruthy();
    expect(screen.getByTestId('svg-xml').props).toMatchObject({ width: 44, height: 44 });
    expect(screen.getByTestId('svg-path').props.fillOpacity).toBeGreaterThan(0);
  });

  it('hideSilhouette: the round flag alone', async () => {
    await render(<PlayerDisc name="Kane" players={11} flag="ENG" silhouette hideSilhouette testID="d" />);
    expect(screen.getByLabelText('Flag of England')).toBeTruthy();
    expect(screen.queryByTestId('svg-path')).toBeNull();
    expect(screen.getByText('Kane')).toBeTruthy();
  });

  it.each([null, undefined, 'XX1'])('hideSilhouette without a known country (%s): the space kept, nothing drawn, the name shown', async (flag) => {
    await render(<PlayerDisc name="Kane" players={11} flag={flag} silhouette hideSilhouette testID="d" />);
    const circle = screen.getByTestId('d-circle');
    expect(StyleSheet.flatten(circle.props.style)).toEqual({ width: 44, height: 44 });
    expect(circle.children).toHaveLength(0);
    expect(screen.queryByLabelText('Unknown country')).toBeNull();
    expect(screen.queryByTestId('svg-path')).toBeNull();
    expect(screen.getByText('Kane')).toBeTruthy();
  });

  it('the silhouette stays without hideSilhouette, with or without a country', async () => {
    await render(<PlayerDisc name="Kane" players={11} flag={null} silhouette />);
    expect(screen.getByLabelText('Unknown country')).toBeTruthy();
    expect(screen.getByTestId('svg-path')).toBeTruthy();
  });

  it('bold: the name; not an empty spot’s line', async () => {
    await render(<PlayerDisc name="Kane" players={11} />);
    expect(StyleSheet.flatten(screen.getByText('Kane').props.style).fontFamily).toBe(fontFamilies.inter.bold);
    await render(<PlayerDisc name="GK" players={11} empty />);
    expect(StyleSheet.flatten(screen.getByText('GK').props.style).fontFamily).toBe(fontFamilies.inter.medium);
  });

  it.each([
    ['Dyslexia-friendly font', { dyslexiaFont: true }, fontFamilies.lexend.bold],
    ['Bold text', { boldText: true }, fontFamilies.inter.extraBold],
  ])('the bold name follows %s', async (_, settings, family) => {
    await render(
      <TestThemeProvider settings={settings}>
        <PlayerDisc name="Kane" players={11} />
      </TestThemeProvider>,
    );
    expect(StyleSheet.flatten(screen.getByText('Kane').props.style).fontFamily).toBe(family);
  });

  it('neither: the initials avatar', async () => {
    await render(<PlayerDisc name="Andreas Georgiou" players={5} />);
    expect(screen.getByText('AG')).toBeTruthy();
  });

  it.each([
    [9.1, 'ratingTop'],
    [8.4, 'green'],
    [7.2, 'greenSoft'],
    [6.6, 'formDraw'],
    [6.1, 'warningLight'],
    [5.4, 'formLoss'],
  ] as const)('rating %s: a box bottom left in its band\'s token (%s)', async (rating, token) => {
    await render(<PlayerDisc name="Kane" players={11} rating={rating} testID="d" />);
    expect(fill('d-rating')).toBe(lightPalette[token]);
    expect(screen.getByText(rating.toFixed(1))).toBeTruthy();
    expect(screen.getByLabelText(`Kane, rating ${rating.toFixed(1)}`)).toBeTruthy();
  });

  it('a club badge bottom right, sized to the circle', async () => {
    await render(
      <PlayerDisc name="Kane" players={11} club={{ clubId: 'c1', code: 'TOT', name: 'Tottenham' }} rating={7.5} testID="d" />,
    );
    expect(screen.getByTestId('d-badge')).toBeTruthy();
    expect(screen.getByText('TOT')).toBeTruthy();
    const badge = screen.getByLabelText('Tottenham badge');
    expect(StyleSheet.flatten(badge.props.style).width).toBe(Math.round(44 * pitchDisc.badgeShare));
    expect(screen.getByLabelText('Kane, rating 7.5, Tottenham')).toBeTruthy();
  });

  it('or a team badge of its own', async () => {
    await render(<PlayerDisc name="Kane" players={6} teamBadge={<Text>TB</Text>} testID="d" />);
    expect(screen.getByTestId('d-badge')).toBeTruthy();
    expect(screen.getByText('TB')).toBeTruthy();
  });

  it('tappable when given onPress: a button that opens the profile', async () => {
    const onPress = jest.fn();
    await render(<PlayerDisc name="Kane" players={11} onPress={onPress} testID="d" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Kane' }));
    expect(onPress).toHaveBeenCalled();
  });

  it('a long name stays on one line, no wider than the share of the circle', async () => {
    await render(<PlayerDisc name="Constantinou-Papadopoulos" players={11} />);
    const name = screen.getByText('Constantinou-Papadopoulos');
    expect(name.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(name.props.style).maxWidth).toBe(44 * pitchDisc.nameShare);
  });

  it('a long name shrinks to fit, never cut with "…" ("F. Beckenbauer", not "Beckenb…")', async () => {
    await render(<PlayerDisc name="F. Beckenbauer" players={11} />);
    const name = screen.getByText('F. Beckenbauer');
    expect(name.props.adjustsFontSizeToFit).toBe(true);
    expect(name.props.minimumFontScale).toBeLessThan(1);
    expect(name.props.ellipsizeMode).toBe('clip');
  });

  it('on a night pitch: the name in the on-night colour', async () => {
    await render(<PlayerDisc name="Kane" players={11} onNight />);
    expect(StyleSheet.flatten(screen.getByText('Kane').props.style).color).toBe(lightPalette.onNight);
    await render(<PlayerDisc name="Kane" players={11} />);
    expect(StyleSheet.flatten(screen.getByText('Kane').props.style).color).toBe(lightPalette.ink);
  });

  it('an empty spot: an outlined circle and its short line, no avatar, rating or badge', async () => {
    await render(<PlayerDisc name="No eligible player" players={7} empty onNight rating={8} testID="d" />);
    const ring = StyleSheet.flatten(screen.getByTestId('d-empty').props.style);
    expect(ring).toMatchObject({ width: 56, height: 56, backgroundColor: 'transparent' });
    expect(ring.borderWidth).toBeGreaterThan(0);
    expect(ring.borderColor).toBe(lightPalette.pitchLine);
    expect(screen.getByText('No eligible player')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('No eligible player').props.style).color).toBe(lightPalette.onNightMuted);
    expect(screen.queryByText('NE')).toBeNull();
    expect(screen.queryByTestId('d-rating')).toBeNull();
  });

  it('a caller can say more than the name to a screen reader', async () => {
    await render(<PlayerDisc name="P. Alepis" players={7} accessibilityLabel="Panos Alepis, Striker, rating 8.9" onPress={jest.fn()} testID="d" />);
    expect(screen.getByTestId('d').props.accessibilityLabel).toBe('Panos Alepis, Striker, rating 8.9');
  });
});
