// Same-name footballers (12 December): a wrong guess of a name several
// footballers share shows the plain name and no flag, so it never claims
// which of them the player meant (Anghelo's decision). Other names show
// their flag and name as before.
import { render, screen } from '@testing-library/react-native';

import { withTheme } from '@/components/ui/test-utils';
import type { Footballer } from '@/lib/dream-teams';

import { WrongGuesses } from './wrong-guesses';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const plain = (props: object) => React.createElement(View, props);
  return { __esModule: true, default: plain, Path: plain, Circle: plain, Line: plain, Rect: plain, G: plain, SvgXml: plain };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const footballer = (id: string, name: string, over: Partial<Footballer> = {}): Footballer => ({
  id,
  name,
  nationality: 'Brazil',
  countryCode: 'BR',
  position: 'MID',
  birthYear: 1980,
  activeFrom: 1998,
  activeTo: 2012,
  shirtColours: [],
  ...over,
});

it.each(['light', 'dark'] as const)('%s: a shared name shows the plain name and no flag', async (appearance) => {
  await render(
    withTheme(
      <WrongGuesses
        guesses={[footballer('Q1', 'Pepe', { displayName: 'Pepe (Brazil)' }), footballer('Q2', 'Xavi', { displayName: 'Xavi', countryCode: 'ES', nationality: 'Spain' })]}
        testID="w"
        rowTestID="w-row"
      />,
      { appearance },
    ),
  );
  const rows = screen.getAllByTestId('w-row');
  expect(rows).toHaveLength(2);
  expect(screen.getByText('Pepe')).toBeTruthy();
  expect(screen.queryByText('Pepe (Brazil)')).toBeNull();
  expect(screen.queryByTestId('w-row-flag-Q1')).toBeNull();
  // A name nobody else has: its flag and name, as before.
  expect(screen.getByText('Xavi')).toBeTruthy();
  expect(screen.getByTestId('w-row-flag-Q2')).toBeTruthy();
});
