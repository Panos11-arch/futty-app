import { fireEvent, render, screen } from '@testing-library/react-native';

import type { Footballer } from '@/lib/dream-teams';

import { FootballerSheet } from './footballer-sheet';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const haaland: Footballer = {
  id: 'Q9007',
  name: 'Erling Haaland',
  nationality: 'Norway',
  position: 'FWD',
  birthYear: 2000,
  activeFrom: 2016,
  activeTo: null,
  shirtColours: [],
};

it('shows name, nationality, position and years active', async () => {
  await render(<FootballerSheet footballer={haaland} onClose={jest.fn()} />);
  expect(screen.getByText('Erling Haaland')).toBeTruthy();
  expect(screen.getByLabelText('Nationality: Norway')).toBeTruthy();
  expect(screen.getByLabelText('Position: Forward')).toBeTruthy();
  expect(screen.getByLabelText('Years active: 2016–now')).toBeTruthy();
  // Read-only: no Replace or Remove.
  expect(screen.queryByText('Replace')).toBeNull();
  expect(screen.queryByText('Remove')).toBeNull();
});

it('leaves out what Wikidata does not have', async () => {
  await render(<FootballerSheet footballer={{ ...haaland, nationality: null, activeFrom: null }} onClose={jest.fn()} />);
  expect(screen.queryByText('Nationality')).toBeNull();
  expect(screen.queryByText('Years active')).toBeNull();
  expect(screen.getByText('Forward')).toBeTruthy();
});

it('on the edit screen: Replace, and Remove which also closes', async () => {
  const onReplace = jest.fn();
  const onRemove = jest.fn();
  const onClose = jest.fn();
  await render(<FootballerSheet footballer={haaland} onClose={onClose} onReplace={onReplace} onRemove={onRemove} />);
  await fireEvent.press(screen.getByTestId('dream-team-replace'));
  expect(onReplace).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('dream-team-remove'));
  expect(onRemove).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it('the flag beside the nationality; none without one', async () => {
  await render(<FootballerSheet footballer={{ ...haaland, countryCode: 'NO' }} onClose={jest.fn()} />);
  expect(screen.getByLabelText('Norway')).toBeTruthy();
  await render(<FootballerSheet footballer={{ ...haaland, nationality: null, countryCode: null }} onClose={jest.fn()} />);
  expect(screen.queryByLabelText('Unknown country')).toBeNull();
});

it('is closed with no footballer', async () => {
  await render(<FootballerSheet footballer={null} onClose={jest.fn()} />);
  expect(screen.queryByTestId('dream-team-footballer-sheet')).toBeNull();
});
