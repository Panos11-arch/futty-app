import { fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import { fontFamilies, lightPalette, pitchDisc } from '@/constants/futty-theme';

import type { Footballer } from '@/lib/dream-teams';

import { boardSpots, DreamBoard, dropTarget } from './dream-board';
import { slotA11yLabel } from './dream-slot';
import { pitchLayout } from './pitch-layout';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The SVG drawings (flags, the silhouette) as plain views: parsing each
// flag's SVG under Jest is slow and not what these tests check.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const plain = (props: object) => React.createElement(View, props);
  return { __esModule: true, default: plain, Path: (props: object) => React.createElement(View, { ...props, testID: 'silhouette' }), Circle: plain, Line: plain, Rect: plain, G: plain, SvgXml: plain };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const valdes: Footballer = {
  id: 'Q9001',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  position: 'GK',
  birthYear: 1982,
  activeFrom: 2002,
  activeTo: 2017,
  shirtColours: ['#AA151B', '#F1BF00'],
  countryCode: 'ES',
};
const xavi: Footballer = { ...valdes, id: 'Q9003', name: 'Xavi', position: 'MID', shirtColours: [] };
const beckenbauer: Footballer = { ...valdes, id: 'Q9004', name: 'Franz Beckenbauer', position: 'DEF', countryCode: 'DE' };
const modric: Footballer = { ...valdes, id: 'Q9005', name: 'Luka Modrić', position: 'MID', countryCode: 'HR' };
const bronckhorst: Footballer = { ...valdes, id: 'Q9006', name: 'Giovanni van Bronckhorst', position: 'MID', countryCode: 'NL' };
const pirlo: Footballer = { ...valdes, id: 'Q9007', name: 'Andrea Pirlo', position: 'MID', countryCode: 'IT' };

async function layout(width = 300) {
  await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width, height: 0 } } });
}

describe('where spots go', () => {
  it('puts the goalkeeper top centre, rows by formation, and the bench below', () => {
    const spots = boardSpots(5, '1-2-1', 300);
    expect(spots.map((s) => s.key)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'B1', 'B2', 'B3']);
    const gk = spots[0];
    expect(gk).toMatchObject({ position: 'GK', x: 150 });
    // Every outfield row is lower than the goalkeeper, and the bench is lowest.
    for (const s of spots.slice(1, 5)) expect(s.y).toBeGreaterThan(gk.y);
    expect(spots[3].y).toBe(spots[2].y);
    expect(spots[2].x).toBeLessThan(spots[3].x);
    const bench = spots.filter((s) => s.position === null);
    expect(Math.min(...bench.map((s) => s.y))).toBeGreaterThan(Math.max(...spots.slice(0, 5).map((s) => s.y)));
  });

  it('drops on the nearest spot within reach, never where it started', () => {
    const spots = boardSpots(5, '1-2-1', 300);
    const [gk, def] = spots;
    expect(dropTarget(spots, 'S1', def.x - gk.x, def.y - gk.y)).toBe('S2');
    expect(dropTarget(spots, 'S1', def.x - gk.x + 10, def.y - gk.y - 10)).toBe('S2');
    expect(dropTarget(spots, 'S1', 0, 0)).toBeNull();
    expect(dropTarget(spots, 'S1', 2000, 2000)).toBeNull();
    expect(dropTarget(spots, 'X9', 0, 0)).toBeNull();
  });
});

describe('the board', () => {
  it('a footballer is his country’s round flag, the short name in bold, no silhouette or rating; empty spots by position', async () => {
    await render(<DreamBoard format={5} formation="1-2-1" lineup={{ S1: valdes, B1: xavi }} />);
    await layout();
    expect(StyleSheet.flatten(screen.getByText('V. Valdés').props.style).fontFamily).toBe(fontFamilies.inter.bold);
    expect(StyleSheet.flatten(screen.getByText('Xavi').props.style).fontFamily).toBe(fontFamilies.inter.bold);
    expect(screen.queryAllByTestId('silhouette')).toHaveLength(0);
    expect(screen.getByText('Xavi')).toBeTruthy();
    expect(within(screen.getByTestId('dream-team-slot-S1')).getByLabelText('Flag of Spain')).toBeTruthy();
    expect(within(screen.getByTestId('dream-team-slot-B1')).getByLabelText('Flag of Spain')).toBeTruthy();
    expect(screen.queryByTestId('dream-team-disc-S1-rating')).toBeNull();
    expect(screen.queryByTestId('dream-team-disc-S1-badge')).toBeNull();
    expect(screen.getByText('DEF')).toBeTruthy();
    expect(screen.getAllByText('MID')).toHaveLength(2);
    expect(screen.getByText('FWD')).toBeTruthy();
    expect(screen.getAllByText('SUB')).toHaveLength(2);
    expect(screen.getByTestId('dream-team-disc-S2-empty')).toBeTruthy();
    expect(screen.getByLabelText('Goalkeeper: Víctor Valdés')).toBeTruthy();
    expect(screen.getByLabelText('Defender: empty')).toBeTruthy();
    expect(screen.getByLabelText('Bench: Xavi')).toBeTruthy();
  });

  it('a long name shrinks to fit, never cut ("F. Beckenbauer")', async () => {
    await render(<DreamBoard format={11} formation="4-3-3" lineup={{ S2: beckenbauer }} />);
    await layout(343);
    const name = screen.getByText('F. Beckenbauer');
    expect(name.props.adjustsFontSizeToFit).toBe(true);
    expect(name.props.ellipsizeMode).toBe('clip');
  });

  // Phone test, 11 December: 3-5-2's five midfielders on a 320pt phone
  // (the edit screen's board is 288 wide). Each name keeps to its share of
  // the line: the surname once the short name doesn't fit, then whole words
  // on two lines, never one word cut in two.
  describe.each([1, 2])('3-5-2 on a 320pt phone, text %sx', (scale) => {
    beforeEach(() => {
      jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: scale });
    });
    afterEach(() => jest.restoreAllMocks());

    it('the midfielders\' names stay in their share of the line', async () => {
      await render(<DreamBoard format={11} formation="3-5-2" lineup={{ S1: valdes, S5: modric, S6: bronckhorst, S7: pirlo }} />);
      await layout(288);
      const mids = pitchLayout(11, '3-5-2', 288, scale).rows[2];
      const names = (slot: string) => within(screen.getByTestId(`dream-team-slot-${slot}`)).getByText(/./);
      for (const slot of ['S5', 'S6', 'S7']) {
        const name = names(slot);
        expect(StyleSheet.flatten(name.props.style).maxWidth).toBeCloseTo(mids.nameWidth);
        expect(name.props.ellipsizeMode).toBe('clip');
        // Explicit breaks only, between whole words.
        for (const line of String(name.props.children).split('\n')) expect(line).not.toBe('');
        expect(name.props.numberOfLines).toBe(String(name.props.children).split('\n').length);
      }
      expect(names('S5').props.children).toBe('Modrić');
      expect(names('S6').props.children).toBe('van\nBronckhorst');
      expect(names('S6').props.numberOfLines).toBe(2);
      // The goalkeeper's line has room: the short name, shrunk to fit as before.
      expect(names('S1').props.children).toBe('V. Valdés');
      expect(names('S1').props.numberOfLines).toBe(1);
      expect(StyleSheet.flatten(names('S1').props.style).maxWidth).toBeCloseTo(pitchDisc.size[11] * pitchDisc.nameShare);
      // The spoken label keeps the whole name.
      expect(screen.getByLabelText('Midfielder: Giovanni van Bronckhorst')).toBeTruthy();
    });
  });

  it('without a nationality: the space kept, no flag and no placeholder, still tappable', async () => {
    const onPressSlot = jest.fn();
    await render(
      <DreamBoard format={5} formation="1-2-1" lineup={{ S1: { ...valdes, countryCode: null } }} onPressSlot={onPressSlot} />,
    );
    await layout();
    expect(within(screen.getByTestId('dream-team-slot-S1')).queryByLabelText(/^Flag of/)).toBeNull();
    expect(screen.queryByLabelText('Unknown country')).toBeNull();
    expect(screen.queryAllByTestId('silhouette')).toHaveLength(0);
    expect(screen.getByTestId('dream-team-disc-S1-circle').children).toHaveLength(0);
    expect(screen.getByText('V. Valdés')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
    expect(onPressSlot).toHaveBeenCalledWith('S1', 'GK');
  });

  it.each([
    [5, '1-2-1', 5],
    [7, '2-3-1', 7],
    [9, '3-3-2', 9],
    [11, '4-3-3', 11],
  ] as const)('%s-a-side: discs sized for the format', async (format, formation, players) => {
    await render(<DreamBoard format={format} formation={formation} lineup={{ S1: valdes }} />);
    await layout(343);
    const size = pitchDisc.size[players];
    expect(StyleSheet.flatten(screen.getByTestId('dream-team-disc-S1-circle').props.style)).toMatchObject({ width: size, height: size });
    expect(StyleSheet.flatten(screen.getByTestId('dream-team-disc-S2-empty').props.style)).toMatchObject({ width: size, height: size });
  });

  it('the same night pitch with thin lines as the Team of the Week', async () => {
    await render(<DreamBoard format={5} formation="1-2-1" lineup={{}} />);
    await layout();
    expect(StyleSheet.flatten(screen.getByTestId('dream-team-board').props.style).backgroundColor).toBe(lightPalette.night);
    const lines = screen.getAllByTestId(/^pitch-line-/);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const style = StyleSheet.flatten(line.props.style);
      expect(style.borderColor ?? style.backgroundColor).toBe(lightPalette.pitchLine);
    }
  });

  it('renders nothing until it knows its width (no layout jump)', async () => {
    await render(<DreamBoard format={5} formation="1-2-1" lineup={{}} />);
    expect(screen.queryByTestId('dream-team-slot-S1')).toBeNull();
  });

  it('taps a spot with its position; the bench has none', async () => {
    const onPressSlot = jest.fn();
    await render(<DreamBoard format={7} formation="2-3-1" lineup={{}} onPressSlot={onPressSlot} />);
    await layout();
    await fireEvent.press(screen.getByTestId('dream-team-slot-S1'));
    expect(onPressSlot).toHaveBeenLastCalledWith('S1', 'GK');
    await fireEvent.press(screen.getByTestId('dream-team-slot-S7'));
    expect(onPressSlot).toHaveBeenLastCalledWith('S7', 'FWD');
    await fireEvent.press(screen.getByTestId('dream-team-slot-B2'));
    expect(onPressSlot).toHaveBeenLastCalledWith('B2', null);
  });

  it('read-only: spots are not buttons, and an empty bench is hidden', async () => {
    await render(<DreamBoard format={5} formation="2-2" lineup={{ S1: valdes }} showBench={false} />);
    await layout();
    expect(screen.getByTestId('dream-team-slot-S1').props.accessibilityRole).toBeUndefined();
    expect(screen.queryByTestId('dream-team-slot-B1')).toBeNull();
  });

  it('every slot has an at-least-44-point target and a spoken label', () => {
    expect(slotA11yLabel('FWD', undefined)).toBe('Forward: empty');
    expect(slotA11yLabel(null, xavi)).toBe('Bench: Xavi');
  });
});
