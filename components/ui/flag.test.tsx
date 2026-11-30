import { render, screen } from '@testing-library/react-native';
import * as RECT_SET from 'country-flag-icons/string/3x2';
import * as SQUARE_SET from 'country-flag-icons/string/1x1';
import { StyleSheet } from 'react-native';

import { Flag } from '@/components/ui/flag';

const SQUARE: Record<string, string> = SQUARE_SET;
const RECT: Record<string, string> = RECT_SET;

// The SVG as a plain view that keeps the props it was drawn with.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, SvgXml: (props: object) => React.createElement(View, { ...props, testID: 'svg' }) };
});

const drawn = () => screen.getByTestId('svg').props as { xml: string; width: number; height: number };
const box = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe('Flag', () => {
  it('round: the square drawing, filling a circle of the size', async () => {
    await render(<Flag code="CY" size={32} testID="f" />);
    expect(drawn()).toMatchObject({ xml: SQUARE.CY, width: 32, height: 32 });
    expect(box('f')).toMatchObject({ width: 32, height: 32, borderRadius: 999, overflow: 'hidden' });
    expect(box('f').backgroundColor).toBeUndefined();
    expect(screen.getByLabelText('Flag of Cyprus')).toBeTruthy();
  });

  it('rect: the 3:2 drawing, size is the height', async () => {
    await render(<Flag code="BR" size={20} shape="rect" testID="f" />);
    expect(drawn()).toMatchObject({ xml: RECT.BR, width: 30, height: 20 });
    expect(box('f')).toMatchObject({ width: 30, height: 20, borderRadius: 0 });
  });

  it.each([
    ['ENG', 'GB_ENG', 'England'],
    ['SCO', 'GB_SCT', 'Scotland'],
    ['WAL', 'GB_WLS', 'Wales'],
    ['NIR', 'GB_NIR', 'Northern Ireland'],
  ] as const)('%s: its own flag, not the Union flag', async (code, key, name) => {
    await render(<Flag code={code} size={24} />);
    expect(drawn().xml).toBe(SQUARE[key]);
    expect(drawn().xml).not.toBe(SQUARE.GB);
    expect(screen.getByLabelText(`Flag of ${name}`)).toBeTruthy();
  });

  it.each([
    ['FRG', 'West Germany', SQUARE.DE],
    ['TCH', 'Czechoslovakia', SQUARE.CZ],
  ])('%s: the flag it flew, named as it was', async (code, name, xml) => {
    await render(<Flag code={code} size={24} />);
    expect(drawn().xml).toBe(xml);
    expect(screen.getByLabelText(`Flag of ${name}`)).toBeTruthy();
  });

  it.each([
    ['GDR', 'East Germany', '#d00'],
    ['URS', 'Soviet Union', '#CC0000'],
    ['YUG', 'Yugoslavia', '#003893'],
  ])('%s: its own drawing', async (code, name, colour) => {
    await render(<Flag code={code} size={24} shape="rect" />);
    expect(drawn().xml).toContain(colour);
    expect(drawn()).toMatchObject({ width: 36, height: 24 });
    expect(screen.getByLabelText(`Flag of ${name}`)).toBeTruthy();
  });

  it.each([['ZZ'], [''], [null], ['CS']])('unknown (%s): a plain neutral circle, never a flag', async (code) => {
    await render(<Flag code={code} size={28} shape="rect" />);
    expect(screen.queryByTestId('svg')).toBeNull();
    expect(box('flag-unknown')).toMatchObject({ width: 28, height: 28, borderRadius: 999 });
    expect(box('flag-unknown').backgroundColor).toBeTruthy();
    expect(screen.getByLabelText('Unknown country')).toBeTruthy();
  });

  it('a label of its own', async () => {
    await render(<Flag code="PT" size={24} accessibilityLabel="Portugal, nationality" />);
    expect(screen.getByLabelText('Portugal, nationality')).toBeTruthy();
  });
});
