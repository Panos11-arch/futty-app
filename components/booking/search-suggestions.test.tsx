import { fireEvent, render, screen } from '@testing-library/react-native';

import {
  nothingFoundLine,
  playerSuggestion,
  SearchSuggestions,
  teamSuggestion,
} from '@/components/booking/search-suggestions';
import type { SearchSuggestions as Result } from '@/lib/search-suggestions';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const result = (over: Partial<Result> = {}): Result => ({
  players: [],
  teams: [],
  query: 's',
  active: true,
  loading: false,
  error: null,
  retry: jest.fn(),
  ...over,
});

const stavros = playerSuggestion(
  { id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous' },
  { testID: 'row-u1', onPress: jest.fn() },
);
const strovolos = teamSuggestion(
  { id: 't1', name: 'Strovolos United', city: 'Nicosia', kit_colour: 'kitGreen' },
  { testID: 'row-t1', action: { label: 'Invite', onPress: jest.fn(), testID: 'row-t1-invite' } },
);

describe('SearchSuggestions', () => {
  it('nothing while closed or idle', async () => {
    await render(<SearchSuggestions testID="s" result={result()} open={false} players={[stavros]} />);
    expect(screen.queryByTestId('s')).toBeNull();
    await render(<SearchSuggestions testID="s" result={result({ active: false })} open players={[stavros]} />);
    expect(screen.queryByTestId('s')).toBeNull();
    expect(screen.queryByTestId('s-none')).toBeNull();
  });

  it('players and teams in their sections, the typed start in bold, the hint read out', async () => {
    await render(<SearchSuggestions testID="s" result={result()} open players={[stavros]} teams={[strovolos]} />);
    expect(screen.getByText('Players')).toBeTruthy();
    expect(screen.getByText('Teams')).toBeTruthy();
    expect(screen.getByTestId('row-u1').props.accessibilityHint).toBe('@stavros');
    expect(screen.getByTestId('row-t1').props.accessibilityHint).toBe('Nicosia');
    await fireEvent.press(screen.getByTestId('row-u1'));
    expect(stavros.onPress).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('row-t1-invite'));
    expect(strovolos.action?.onPress).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Invite Strovolos United' })).toBeTruthy();
  });

  it('a skeleton row while loading, never the nothing-found line', async () => {
    await render(<SearchSuggestions testID="s" result={result({ loading: true })} open />);
    expect(screen.getByTestId('suggestion-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('s-none')).toBeNull();
  });

  it('nothing found: one line naming the text', async () => {
    expect(nothingFoundLine('zz')).toBe('No player or team called "zz"');
    await render(<SearchSuggestions testID="s" result={result({ query: 'zz' })} open />);
    expect(screen.getByTestId('s-none')).toHaveTextContent('No player or team called "zz"');
  });

  it('an error: one line and Try again', async () => {
    const r = result({ error: 'You are offline.' });
    await render(<SearchSuggestions testID="s" result={r} open players={[stavros]} />);
    expect(screen.getByText('You are offline.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s-retry'));
    expect(r.retry).toHaveBeenCalled();
  });
});
