// R5c part 2 (restyle only, image 25): Your activity's Teams as pill rows
// with the record in a grey pill (same words), and a saved search as a white
// card with a search circle in front, its filters as grey pills that wrap,
// and Delete as a red circle. Delete works as today: at once, with no
// confirmation (there is none today), the same test ID and the same label for
// screen readers.
import '../account/mocks';

import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import TeamsScreen from '@/app/account/activity/teams';
import { SavedSearchesList, type SavedSearchesListProps } from '@/components/booking/saved-searches-list';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, radius } from '@/constants/futty-theme';
import type { SavedSearch } from '@/lib/saved-searches';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/lib/use-my-teams', () => ({
  useMyTeams: () => ({
    status: 'ready',
    reload: jest.fn(),
    teams: [
      { role: 'captain', team: { id: 't1', name: 'Latsia FC', city: 'Nicosia', played: 3, won: 2, drawn: 0, lost: 1 } },
    ],
  }),
}));

const hidden = { includeHiddenElements: true };
const byId = (testID: string) => screen.getByTestId(testID, hidden);

const search: SavedSearch = {
  id: 's1',
  day: '2026-11-19',
  weekday: null,
  from_local: '18:00:00',
  to_local: '21:00:00',
  minutes: 60,
  format: '5-a-side',
  city: null,
  area: 'Nicosia (Strovolos)',
  created_at: '2026-11-18T10:00:00Z',
};
function props(over: Partial<SavedSearchesListProps> = {}): SavedSearchesListProps {
  return {
    searches: { status: 'ready', data: [search] },
    deletingId: null,
    error: null,
    onDelete: jest.fn(),
    onRetry: jest.fn(),
    onNewSearch: jest.fn(),
    ...over,
  };
}

describe('Your activity: Teams', () => {
  it.each(['light', 'dark'] as const)('%s: a pill row per team, the record in a grey pill', async (scheme) => {
    await show(<TeamsScreen />, scheme, 1, 1);
    const row = screen.getByRole('button', { name: /^Latsia FC, Captain/ });
    expect(flatStyle(row).borderRadius).toBe(radius.pill);
    expect(flatStyle(byId('team-t1-circle')).backgroundColor).toBe(palette(scheme).night);
    expect(flatStyle(byId('team-t1-record')).backgroundColor).toBe(palette(scheme).fill);
    expect(screen.getByText('3P 2W 0D 1L', hidden)).toBeTruthy();
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/team', params: { teamId: 't1' } });
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<TeamsScreen />, scheme, slider, phone);
    expectNotCut('Latsia FC');
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<TeamsScreen />, scheme, key);
    expectFollows('Latsia FC', key);
  });
});

describe('Saved searches (image 25)', () => {
  it.each(['light', 'dark'] as const)('%s: a white card, a search circle, filters as pills, Delete as a red circle', async (scheme) => {
    await show(<SavedSearchesList {...props()} />, scheme, 1, 1);
    const p = palette(scheme);
    expect(flatStyle(screen.getByTestId('saved-search-s1')).borderRadius).toBe(radius.card);
    expect(flatStyle(byId('saved-search-s1-circle')).backgroundColor).toBe(p.fill);
    const del = screen.getByTestId('delete-s1');
    expect(del.props.accessibilityLabel).toBe('Delete');
    expect(flatStyle(del).width).toBe(controlSize.circle.md);
    expect(flatStyle(del).borderRadius).toBe(radius.pill);
    expect(flatStyle(del).backgroundColor).toBe(p.dangerLight);
  });

  it('Delete deletes at once, as today', async () => {
    const p = props();
    await show(<SavedSearchesList {...p} />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('delete-s1'));
    expect(p.onDelete).toHaveBeenCalledWith('s1');
  });

  it('while it deletes, the circle is busy', async () => {
    await show(<SavedSearchesList {...props({ deletingId: 's1' })} />, 'light', 1, 1);
    expect(screen.getByTestId('delete-s1').props.accessibilityState).toMatchObject({ busy: true });
  });

  it.each(CASES)('%s, %s: a filter is never cut', async (scheme, _label, slider, phone) => {
    await show(<SavedSearchesList {...props()} />, scheme, slider, phone);
    expectNotCut('5-a-side');
    expectNotCut('Nicosia (Strovolos)');
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<SavedSearchesList {...props()} />, scheme, key);
    expectFollows('Add search', key);
  });
});
