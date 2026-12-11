// A La Rouleta's block on its booking page (Panos, 11 December, decisions 4
// to 6): teams counted ("1 of 4 teams"), each team with its players, the team
// invites in place of the ordinary invites, and Find players for a captain's
// own team with its missing places (the server's count). English and Greek.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { LaRouletaBookingBlock, type LaRouletaBookingBlockProps } from '@/components/booking/la-rouleta-booking-block';
import { i18n } from '@/lib/i18n';
import type { JoinDetail } from '@/lib/la-rouleta-join';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const lions = {
  slot: 1,
  team_id: 'ta',
  name: 'Kato Lions',
  captain_id: 'cap-a',
  captain_name: 'Andreas K',
  missing: 2,
  open_post: null,
  counted: true,
  players: [
    { profile_id: 'cap-a', name: 'Andreas K', status: 'authorized' },
    { profile_id: 'p2', name: 'Marios L', status: 'pending' },
    { profile_id: 'p3', name: null, status: 'pending' },
  ],
};

const detail = (over: Partial<JoinDetail> = {}): JoinDetail => ({
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'Olympia Pitches',
  day: '2026-12-19',
  start_time: '18:00:00',
  end_time: '20:00:00',
  format: '5-a-side',
  signups_close_at: '2026-12-18T16:00:00Z',
  status: 'open',
  confirmed: false,
  is_public: true,
  team_cents: 6000,
  format_players: 5,
  teams: [lions],
  ...over,
});

function props(over: Partial<LaRouletaBookingBlockProps> = {}): LaRouletaBookingBlockProps {
  return {
    detail: detail(),
    userId: 'cap-a',
    onOpenInvites: jest.fn(),
    onOpenTeam: jest.fn(),
    onFindPlayers: jest.fn(async () => null),
    onStopPost: jest.fn(async () => null),
    ...over,
  };
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('LaRouletaBookingBlock', () => {
  it('counts teams, not places: each team with its captain, players x/5 and their names', async () => {
    await render(<LaRouletaBookingBlock {...props()} />);
    expect(screen.getByText('1 of 4 teams')).toBeTruthy();
    expect(screen.queryByText(/of 20/)).toBeNull();
    const team = screen.getByTestId('booking-la-rouleta-team-ta');
    expect(team).toHaveTextContent(/Kato Lions/);
    expect(team).toHaveTextContent(/Captain: Andreas K/);
    expect(screen.getByTestId('booking-la-rouleta-count-ta').props.accessibilityLabel).toBe('3/5');
    const players = screen.getByTestId('booking-la-rouleta-players-ta');
    expect(within(players).getByText('Andreas K')).toBeTruthy();
    expect(within(players).getByText('Marios L')).toBeTruthy();
    expect(within(players).getByText('A player')).toBeTruthy();
    expect(within(team).getByText('Your team')).toBeTruthy();
    for (const slot of [2, 3, 4]) expect(screen.getByTestId(`booking-la-rouleta-free-${slot}`)).toHaveTextContent('Free place');
  });

  it('team invites open the La Rouleta page; a team opens its page', async () => {
    const p = props();
    await render(<LaRouletaBookingBlock {...p} />);
    await fireEvent.press(screen.getByTestId('booking-la-rouleta-invites'));
    expect(p.onOpenInvites).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Kato Lions'));
    expect(p.onOpenTeam).toHaveBeenCalledWith('ta');
  });

  it('the captain: his team misses 2, Find players posts for his own team', async () => {
    const p = props();
    await render(<LaRouletaBookingBlock {...p} />);
    expect(screen.getByTestId('booking-la-rouleta-missing')).toHaveTextContent('Your team is missing 2 players.');
    expect(screen.getByText('Premium players join your team for this one only.')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('booking-la-rouleta-find-players'));
    });
    expect(p.onFindPlayers).toHaveBeenCalledWith('ta');
  });

  it('one missing: the singular', async () => {
    await render(<LaRouletaBookingBlock {...props({ detail: detail({ teams: [{ ...lions, missing: 1 }] }) })} />);
    expect(screen.getByTestId('booking-la-rouleta-missing')).toHaveTextContent('Your team is missing 1 player.');
  });

  it('a refusal shows in words', async () => {
    await render(<LaRouletaBookingBlock {...props({ onFindPlayers: jest.fn(async () => 'This team is full.') })} />);
    await act(async () => {
      await fireEvent.press(screen.getByTestId('booking-la-rouleta-find-players'));
    });
    expect(screen.getByText('This team is full.')).toBeTruthy();
  });

  it('his open post: how many joined, and Stop looking', async () => {
    const p = props({ detail: detail({ teams: [{ ...lions, open_post: { id: 'post1', players_needed: 2, joined: 1 } }] }) });
    await render(<LaRouletaBookingBlock {...p} />);
    expect(screen.getByTestId('booking-la-rouleta-post-open')).toHaveTextContent('Post open: 1 of 2 joined.');
    expect(screen.queryByTestId('booking-la-rouleta-find-players')).toBeNull();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('booking-la-rouleta-stop-post'));
    });
    expect(p.onStopPost).toHaveBeenCalledWith('post1');
  });

  it('a player who isn’t a captain, a full team or a cancelled La Rouleta: no Find players', async () => {
    await render(<LaRouletaBookingBlock {...props({ userId: 'p2' })} />);
    expect(screen.queryByTestId('booking-la-rouleta-find')).toBeNull();
    await screen.unmount();
    await render(<LaRouletaBookingBlock {...props({ detail: detail({ teams: [{ ...lions, missing: 0 }] }) })} />);
    expect(screen.queryByTestId('booking-la-rouleta-find')).toBeNull();
    await screen.unmount();
    await render(<LaRouletaBookingBlock {...props({ detail: detail({ status: 'cancelled' }) })} />);
    expect(screen.queryByTestId('booking-la-rouleta-find')).toBeNull();
    expect(screen.queryByTestId('booking-la-rouleta-invites')).toBeNull();
  });

  it('in Greek: «1 από 4 ομάδες», the captain, Βρες άτομα and team invites', async () => {
    await i18n.changeLanguage('el');
    await render(<LaRouletaBookingBlock {...props()} />);
    expect(screen.getByText('1 από 4 ομάδες')).toBeTruthy();
    expect(screen.getByText('Αρχηγός: Andreas K')).toBeTruthy();
    expect(screen.getByText('Η ομάδα σου')).toBeTruthy();
    expect(screen.getAllByText('Ελεύθερη θέση')).toHaveLength(3);
    expect(screen.getByText('Προσκλήσεις ομάδων')).toBeTruthy();
    expect(screen.getByText('Λείπουν 2 άτομα από την ομάδα σου.')).toBeTruthy();
    expect(screen.getByText('Άτομα με Premium μπαίνουν στην ομάδα σου μόνο εδώ.')).toBeTruthy();
    expect(screen.getByText('Βρες άτομα')).toBeTruthy();
    expect(screen.getByText('Ένα άτομο')).toBeTruthy();
    await screen.unmount();
    await render(<LaRouletaBookingBlock {...props({ detail: detail({ teams: [{ ...lions, missing: 1 }] }) })} />);
    expect(screen.getByText('Λείπει 1 άτομο από την ομάδα σου.')).toBeTruthy();
    await screen.unmount();
    await render(
      <LaRouletaBookingBlock {...props({ detail: detail({ teams: [{ ...lions, open_post: { id: 'post1', players_needed: 2, joined: 1 } }] }) })} />,
    );
    expect(screen.getByText('Ανοιχτή ανάρτηση: μπήκαν 1 από 2.')).toBeTruthy();
    expect(screen.getByText('Σταμάτα την αναζήτηση')).toBeTruthy();
  });
});
