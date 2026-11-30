// The keyboard sweep: the searches inside sheets and the full-screen picker.
// For each: the return key reads Search and closes the keyboard; dragging
// the results closes it; a result tapped with it up is chosen on the first
// tap. (Sheet itself rising above the keyboard: components/ui/sheet.test.tsx.)
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';

import { WherePicker } from '@/components/booking/book-search/where-picker';
import { OptionSheet } from '@/components/competition/option-sheet';
import { FootballerSearchSheet, SEARCH_DEBOUNCE_MS } from '@/components/dream-team/footballer-search-sheet';

const mockSearch = jest.fn();
jest.mock('@/lib/dream-teams', () => ({
  ...jest.requireActual('@/lib/dream-teams'),
  searchFootballers: (...a: unknown[]) => mockSearch(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

let dismiss: jest.SpyInstance;
beforeEach(() => {
  dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  mockSearch.mockReset();
});
afterEach(() => dismiss.mockRestore());

/** The return key reads Search and closes the keyboard. */
async function expectSearchKey(id: string) {
  const input = screen.getByTestId(id);
  expect(input.props.returnKeyType).toBe('search');
  expect(input.props.submitBehavior).toBe('blurAndSubmit');
  await fireEvent(input, 'submitEditing');
  expect(dismiss).toHaveBeenCalled();
}

/** Dragging the results closes the keyboard; a tap with it up works the first time. */
function expectResultsList(list: { props: Record<string, unknown> }) {
  expect(list.props.keyboardDismissMode).toBe('on-drag');
  expect(list.props.keyboardShouldPersistTaps).toBe('handled');
}

describe('Select team (OptionSheet with a search: E2E Cup → Matches → By team)', () => {
  it('Search closes the keyboard; a team tapped with the keyboard up is chosen', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(
      <OptionSheet
        visible
        onClose={onClose}
        title="Team"
        search
        options={[
          { key: 't1', label: 'Kato Lions' },
          { key: 't2', label: 'Paphos Five' },
        ]}
        selectedKey={null}
        onSelect={onSelect}
        testID="tournament-team"
      />,
    );
    await fireEvent.changeText(screen.getByTestId('tournament-team-search'), 'pap');
    await expectSearchKey('tournament-team-search');
    expectResultsList(screen.getByTestId('tournament-team'));
    await fireEvent.press(screen.getByTestId('tournament-team-t2'));
    expect(onSelect).toHaveBeenCalledWith('t2');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Dream team: Pick a FWD', () => {
  it('Search closes the keyboard; a player tapped with the keyboard up is picked', async () => {
    jest.useFakeTimers();
    try {
      mockSearch.mockResolvedValue({
        data: [
          { id: 'f1', name: 'Harry Kane', position: 'FWD', nationality: 'England', birthYear: 1993, activeFrom: 2010, activeTo: null, shirtColours: [] },
        ],
        error: null,
      });
      const onPick = jest.fn();
      await render(<FootballerSearchSheet visible position="FWD" inTeam={[]} onPick={onPick} onClose={jest.fn()} />);
      await fireEvent.changeText(screen.getByTestId('dream-team-search-input'), 'kane');
      await act(async () => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
      });
      await expectSearchKey('dream-team-search-input');
      const row = await screen.findByTestId('dream-team-search-row');
      expectResultsList(screen.getByTestId('dream-team-search-list'));
      await fireEvent.press(row);
      expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }));
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('Where do you want to play? (Book a pitch, Find a match)', () => {
  it('Search closes the keyboard; a venue tapped with the keyboard up is picked', async () => {
    const onPick = jest.fn();
    await render(
      <WherePicker
        visible
        onClose={jest.fn()}
        towns={['Limassol']}
        venues={[{ id: 'v2', name: 'Nuevo Campo', city: 'Limassol' }]}
        recents={[]}
        onPick={onPick}
        onMissingVenue={jest.fn()}
      />,
    );
    await fireEvent.changeText(screen.getByTestId('book-where-input'), 'campo');
    await expectSearchKey('book-where-input');
    expectResultsList(screen.getByTestId('book-where-results'));
    await fireEvent.press(screen.getByTestId('book-where-venue-v2'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: 'venue' }));
  });
});
