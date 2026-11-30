import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { badgeInk, ClubBadge, clubCode, clubFallbackKit } from '@/components/ui/club-badge';
import { KIT_COLOUR_NAMES, kitColours } from '@/constants/futty-theme';

// The SVG as plain views that keep the props they were drawn with.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Circle: (props: object) => React.createElement(View, { ...props, testID: 'circle' }),
  };
});

const circles = () => screen.getAllByTestId('circle').map((c) => c.props as { r: number; fill: string });
const codeInk = (code: string) => StyleSheet.flatten(screen.getByText(code).props.style).color;

describe('clubCode', () => {
  it.each([
    ['rma', null, 'RMA'],
    ['Liverpool', null, 'LIV'],
    [null, 'Real Madrid', 'RM'],
    [null, 'Manchester United FC', 'MU'],
    [null, 'FC Barcelona', 'BAR'],
    [null, 'AC Omonia Nicosia', 'ON'],
    [null, 'Paris Saint-Germain', 'PS'],
    [null, 'Atlético de Madrid', 'AM'],
    [null, 'Anorthosis', 'ANO'],
    ['', 'Apollon Limassol', 'AL'],
    [null, null, ''],
  ])('%s / %s: %s', (code, name, expected) => {
    expect(clubCode(code, name)).toBe(expected);
  });
});

describe('clubFallbackKit', () => {
  it('always the same kit colour for the same club, one of the palette', () => {
    const kit = clubFallbackKit('club-123');
    expect(clubFallbackKit('club-123')).toBe(kit);
    expect(KIT_COLOUR_NAMES).toContain(kit);
  });

  it('different clubs spread over the palette', () => {
    const kits = new Set(Array.from({ length: 40 }, (_, i) => clubFallbackKit(`club-${i}`)));
    expect(kits.size).toBeGreaterThan(4);
  });
});

describe('ClubBadge', () => {
  it('the club\'s two colours: the first fills it, the second is the ring; its code in the middle', async () => {
    await render(<ClubBadge clubId="c1" code="RMA" name="Real Madrid" colours={['#1D428A', '#FFD100']} size={40} />);
    expect(circles()).toEqual([
      expect.objectContaining({ r: 50, fill: '#FFD100' }),
      expect.objectContaining({ r: 40, fill: '#1D428A' }),
    ]);
    expect(screen.getByText('RMA')).toBeTruthy();
    expect(codeInk('RMA')).toBe(kitColours.kitBlack.label);
    expect(screen.getByLabelText('Real Madrid badge')).toBeTruthy();
  });

  it('a light fill gets the dark ink', async () => {
    await render(<ClubBadge clubId="c1" code="TOT" colours={['#FFFFFF', '#132257']} size={40} />);
    expect(codeInk('TOT')).toBe(kitColours.kitWhite.label);
    expect(screen.getByLabelText('TOT badge')).toBeTruthy();
  });

  it('no colours (or unreadable ones): the kit colour picked from the club id, the same every time', async () => {
    const kit = kitColours[clubFallbackKit('club-xyz')];
    const view = await render(<ClubBadge clubId="club-xyz" name="Ethnikos Achna" size={32} />);
    expect(circles().map((c) => c.fill)).toEqual([kit.shirt, kit.shirt]);
    expect(codeInk('EA')).toBe(kit.label);
    await view.rerender(<ClubBadge clubId="club-xyz" name="Ethnikos Achna" colours={['red', 'blue']} size={32} />);
    expect(circles().map((c) => c.fill)).toEqual([kit.shirt, kit.shirt]);
  });

  it('never more than 3 letters', async () => {
    await render(<ClubBadge clubId="c2" code="ABCDE" size={24} />);
    expect(screen.getByText('ABC')).toBeTruthy();
  });

  it('badgeInk: dark on light, light on dark', () => {
    expect(badgeInk('#FFFFFF')).toBe(kitColours.kitWhite.label);
    expect(badgeInk('#FFD100')).toBe(kitColours.kitWhite.label);
    expect(badgeInk('#111111')).toBe(kitColours.kitBlack.label);
  });
});
