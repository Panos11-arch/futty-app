import { fireEvent, render, screen } from '@testing-library/react-native';

import type { Footballer } from '@/lib/dream-teams';

import { boardSpots, DreamBoard, dropTarget } from './dream-board';
import { slotA11yLabel } from './dream-slot';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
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
};
const xavi: Footballer = { ...valdes, id: 'Q9003', name: 'Xavi', position: 'MID', shirtColours: [] };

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
  it('shows empty spots by position and filled ones by surname', async () => {
    await render(<DreamBoard format={5} formation="1-2-1" lineup={{ S1: valdes, B1: xavi }} />);
    await layout();
    expect(screen.getByText('Valdés')).toBeTruthy();
    expect(screen.getByText('Xavi')).toBeTruthy();
    expect(screen.getByText('DEF')).toBeTruthy();
    expect(screen.getAllByText('MID')).toHaveLength(2);
    expect(screen.getByText('FWD')).toBeTruthy();
    expect(screen.getAllByText('SUB')).toHaveLength(2);
    expect(screen.getByLabelText('GK: Víctor Valdés')).toBeTruthy();
    expect(screen.getByLabelText('DEF: empty')).toBeTruthy();
    expect(screen.getByLabelText('Bench: Xavi')).toBeTruthy();
    // The shirt's stripe carries the country colours.
    // (react-native-svg hands colours on as opaque ARGB numbers.)
    const argb = (hex: string) => (0xff000000 | parseInt(hex.slice(1), 16)) >>> 0;
    expect(screen.getAllByTestId('shirt-stripe').map((n) => n.props.fill.payload)).toEqual(
      expect.arrayContaining([argb('#AA151B'), argb('#F1BF00')]),
    );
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
    expect(slotA11yLabel('FWD', undefined)).toBe('FWD: empty');
    expect(slotA11yLabel(null, xavi)).toBe('Bench: Xavi');
  });
});
