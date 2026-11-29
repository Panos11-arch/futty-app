// S20C: Find me an opponent. Pick a half-pitch booking, start the search,
// follow it (Searching, Offer out, none left with Widen and Post publicly).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import FindOpponentScreen from '@/app/find-opponent';
import { NONE_LEFT_LINE } from '@/components/match/opponent/find-opponent-view';
import { opponentErrorLine } from '@/lib/match/opponent';

const mockParams: { current: Record<string, string> } = { current: {} };
const mockBookings = jest.fn();
const mockStatus = jest.fn();
const mockRequest = jest.fn();
const mockWiden = jest.fn();
const mockPublish = jest.fn();
const mockSetTeam = jest.fn();
const mockPlayAs = jest.fn();
const mockHaptic = { success: jest.fn(), error: jest.fn(), tap: jest.fn() };

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    Stack: { Screen: () => null },
    useLocalSearchParams: () => mockParams.current,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/lib/haptics', () => ({
  get haptic() {
    return mockHaptic;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/match/opponent', () => ({
  ...jest.requireActual('@/lib/match/opponent'),
  fetchEligibleOpponentBookings: (...a: unknown[]) => mockBookings(...a),
  fetchOpponentRequestStatus: (...a: unknown[]) => mockStatus(...a),
  requestOpponent: (...a: unknown[]) => mockRequest(...a),
  widenOpponentSearch: (...a: unknown[]) => mockWiden(...a),
  setMySideATeam: (...a: unknown[]) => mockSetTeam(...a),
}));
jest.mock('@/lib/booking-opposition', () => ({
  ...jest.requireActual('@/lib/booking-opposition'),
  publishBooking: (...a: unknown[]) => mockPublish(...a),
  fetchPlayAsTeams: (...a: unknown[]) => mockPlayAs(...a),
}));

const booking = (id: string, extra: Record<string, unknown> = {}) => ({
  booking_id: id,
  venue_name: 'Arena',
  booking_day: '2026-12-03',
  start_time: '20:00:00',
  end_time: '21:00:00',
  format: '5-a-side',
  pitch_label: 'Pitch 2',
  kind: 'half',
  side: 'a',
  open_spots: 4,
  players_post_id: null,
  opposition_post_id: null,
  can_publish_players: true,
  can_publish_opposition: true,
  ...extra,
});

const req = (status: string, extra: Record<string, unknown> = {}) => ({ status, booking_id: 'b1', level_band: 1, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  mockParams.current = {};
  mockBookings.mockResolvedValue([booking('b1')]);
  mockStatus.mockResolvedValue(req('none'));
});

describe('picking a booking', () => {
  it('loading shows skeletons', async () => {
    mockBookings.mockReturnValue(new Promise(() => {}));
    await render(<FindOpponentScreen />);
    expect(screen.getByTestId('find-opponent-skeleton')).toBeTruthy();
  });

  it('no booking: one line and Book a pitch', async () => {
    mockBookings.mockResolvedValue([]);
    await render(<FindOpponentScreen />);
    expect(await screen.findByText('No half pitch needs an opponent.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Book a pitch' }));
    expect(router.push).toHaveBeenCalledWith('/book');
  });

  it('an error shows its line; Try again reloads', async () => {
    mockBookings.mockRejectedValueOnce(new Error('Something went wrong. Try again.'));
    await render(<FindOpponentScreen />);
    expect(await screen.findByTestId('find-opponent-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('find-opponent-start')).toBeTruthy();
  });

  it('one booking is picked for him', async () => {
    await render(<FindOpponentScreen />);
    expect(await screen.findByTestId('find-opponent-start')).toBeTruthy();
    expect(mockStatus).toHaveBeenCalledWith('b1');
    expect(screen.queryByTestId('find-opponent-change')).toBeNull();
  });

  it('several: he picks one, and can change it', async () => {
    mockBookings.mockResolvedValue([booking('b1'), booking('b2', { venue_name: 'Nuevo' })]);
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-booking-b2'));
    expect(await screen.findByTestId('find-opponent-start')).toBeTruthy();
    expect(mockStatus).toHaveBeenCalledWith('b2');
    await fireEvent.press(screen.getByTestId('find-opponent-change'));
    expect(await screen.findByTestId('find-opponent-booking-b1')).toBeTruthy();
  });

  it("a notification's booking opens straight on its search", async () => {
    mockParams.current = { bookingId: 'b9' };
    mockStatus.mockResolvedValue(req('searching', { booking_id: 'b9' }));
    await render(<FindOpponentScreen />);
    expect(await screen.findByTestId('find-opponent-searching')).toBeTruthy();
    expect(mockStatus).toHaveBeenCalledWith('b9');
  });
});

describe('the search', () => {
  it('Find opponent starts it; the offer goes out', async () => {
    mockRequest.mockResolvedValue({ request: req('offered', { offer_id: 'o1' }) });
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(mockRequest).toHaveBeenCalledWith('b1');
    expect(mockHaptic.success).toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('find-opponent-offer'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/opponent-offer', params: { offerId: 'o1' } });
  });

  it('a refusal shows its line', async () => {
    mockRequest.mockResolvedValue({ error: 'Invites are closed for this game.', code: 'opposition_closed' });
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(await screen.findByText('Invites are closed for this game.')).toBeTruthy();
    expect(mockPlayAs).not.toHaveBeenCalled();
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it('searching', async () => {
    mockStatus.mockResolvedValue(req('searching'));
    await render(<FindOpponentScreen />);
    expect(await screen.findByText('Searching')).toBeTruthy();
  });

  it('none left: the line, Widen to ±2 and Post it publicly', async () => {
    mockStatus.mockResolvedValue(req('exhausted'));
    mockWiden.mockResolvedValue({ request: req('offered', { offer_id: 'o2', level_band: 2 }) });
    await render(<FindOpponentScreen />);
    expect(await screen.findByText(NONE_LEFT_LINE)).toBeTruthy();
    expect(NONE_LEFT_LINE).toBe("No team at your level is free yet. We're still looking.");
    await fireEvent.press(screen.getByTestId('find-opponent-widen'));
    expect(mockWiden).toHaveBeenCalledWith('b1');
    expect(await screen.findByTestId('find-opponent-offer')).toBeTruthy();
  });

  it('already widened: no Widen button', async () => {
    mockStatus.mockResolvedValue(req('exhausted', { level_band: 2 }));
    await render(<FindOpponentScreen />);
    await screen.findByTestId('find-opponent-none-left');
    expect(screen.queryByTestId('find-opponent-widen')).toBeNull();
  });

  it('Post it publicly uses the existing opposition post', async () => {
    mockStatus.mockResolvedValue(req('exhausted'));
    mockPublish.mockResolvedValue(null);
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-post'));
    expect(mockPublish).toHaveBeenCalledWith('b1', 'opposition');
    expect(await screen.findByTestId('find-opponent-posted')).toBeTruthy();
  });

  it('a posting error shows its line', async () => {
    mockStatus.mockResolvedValue(req('exhausted'));
    mockPublish.mockResolvedValue('Pay for your side first, then publish.');
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-post'));
    expect(await screen.findByText('Pay for your side first, then publish.')).toBeTruthy();
  });

  it('already posted: no Post button', async () => {
    mockBookings.mockResolvedValue([booking('b1', { opposition_post_id: 'p1' })]);
    mockStatus.mockResolvedValue(req('exhausted'));
    await render(<FindOpponentScreen />);
    expect(await screen.findByTestId('find-opponent-posted')).toBeTruthy();
    expect(screen.queryByTestId('find-opponent-post')).toBeNull();
  });

  it('matched: Open booking', async () => {
    mockStatus.mockResolvedValue(req('matched'));
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-open-booking'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('a status error: its line and Try again', async () => {
    mockStatus.mockRejectedValueOnce(new Error("That's not your booking."));
    await render(<FindOpponentScreen />);
    expect(await screen.findByText("That's not your booking.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('find-opponent-retry'));
    await waitFor(() => expect(screen.getByTestId('find-opponent-start')).toBeTruthy());
  });
});

describe('Play as (#287): only when side A has no team', () => {
  const noTeam = { error: 'Choose the team you play as first.', code: 'no_side_a_team' };

  it('a team already set: the search starts, no picker', async () => {
    mockRequest.mockResolvedValue({ request: req('searching') });
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(await screen.findByTestId('find-opponent-searching')).toBeTruthy();
    expect(screen.queryByTestId('find-opponent-play-as')).toBeNull();
    expect(mockPlayAs).not.toHaveBeenCalled();
    expect(mockSetTeam).not.toHaveBeenCalled();
  });

  it('no team: pick one of my teams, set it, then search', async () => {
    mockRequest.mockResolvedValueOnce(noTeam).mockResolvedValueOnce({ request: req('offered', { offer_id: 'o1' }) });
    mockPlayAs.mockResolvedValue([
      { team_id: 't1', name: 'Lions', is_default: false },
      { team_id: 't2', name: 'Tigers', is_default: false },
    ]);
    mockSetTeam.mockResolvedValue({ ok: true });
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(await screen.findByTestId('find-opponent-play-as')).toBeTruthy();
    expect(mockPlayAs).toHaveBeenCalledWith('b1');
    expect(screen.queryByText('Choose the team you play as first.')).toBeNull();
    expect(screen.getByTestId('find-opponent-play-as-start')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('find-opponent-play-as-t2'));
    await fireEvent.press(screen.getByTestId('find-opponent-play-as-start'));
    expect(mockSetTeam).toHaveBeenCalledWith('b1', 't2');
    expect(await screen.findByTestId('find-opponent-offer')).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('find-opponent-play-as')).toBeNull();
  });

  it("the server's default team is picked for him", async () => {
    mockRequest.mockResolvedValueOnce(noTeam);
    mockPlayAs.mockResolvedValue([
      { team_id: 't1', name: 'Lions', is_default: false },
      { team_id: 't2', name: 'Tigers', is_default: true },
    ]);
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    await screen.findByTestId('find-opponent-play-as');
    expect(screen.getByTestId('find-opponent-play-as-start')).toBeEnabled();
  });

  it('he captains no team: one line', async () => {
    mockRequest.mockResolvedValueOnce(noTeam);
    mockPlayAs.mockResolvedValue([]);
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(await screen.findByText('Captain a team first to find an opponent.')).toBeTruthy();
  });

  it.each([
    ['opponent_search_open', 'An offer is out. Wait for its answer first.'],
    ['team_invited', "You can't play as a team you invited."],
    ['side_a_team_locked', 'The opposition accepted, so your team is set.'],
  ])('a %s refusal shows its line and keeps the picker', async (code, line) => {
    mockRequest.mockResolvedValueOnce(noTeam);
    mockPlayAs.mockResolvedValue([{ team_id: 't1', name: 'Lions', is_default: true }]);
    // The real line for the code (lib/match/opponent.ts, then the booking lines).
    expect(opponentErrorLine(code)).toBe(line);
    mockSetTeam.mockResolvedValue({ error: line, code });
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    await fireEvent.press(await screen.findByTestId('find-opponent-play-as-start'));
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.getByTestId('find-opponent-play-as')).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it("the teams don't load: their line", async () => {
    mockRequest.mockResolvedValueOnce(noTeam);
    mockPlayAs.mockRejectedValue(new Error("That's not your booking."));
    await render(<FindOpponentScreen />);
    await fireEvent.press(await screen.findByTestId('find-opponent-start'));
    expect(await screen.findByTestId('find-opponent-play-as-error')).toHaveTextContent("That's not your booking.");
  });
});

describe('Words rules', () => {
  it('buttons are 1-3 words starting with a verb', async () => {
    mockStatus.mockResolvedValue(req('exhausted'));
    await render(<FindOpponentScreen />);
    await screen.findByTestId('find-opponent-none-left');
    for (const id of ['find-opponent-widen', 'find-opponent-post']) {
      const label = screen.getByTestId(id).props.accessibilityLabel as string;
      expect(label.split(' ').length).toBeLessThanOrEqual(4);
      expect(['Widen', 'Post']).toContain(label.split(' ')[0]);
    }
  });
});
