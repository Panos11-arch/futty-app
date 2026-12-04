import { fireEvent, render, screen } from '@testing-library/react-native';

import { MatchMotm } from '@/components/match/match-motm';
import { mockMatchPage, mockPagePlayer, mockRoster, PAGE_CLOSED, PAGE_OPEN } from '@/lib/match/mock';
import { castMotmVote } from '@/lib/match/page-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock()
);
jest.mock('@/lib/match/page-api', () => ({ castMotmVote: jest.fn() }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));

const vote = castMotmVote as jest.Mock;

beforeEach(() => {
  vote.mockReset().mockResolvedValue({ error: null });
  mockPush.mockReset();
});

async function show({
  page = mockMatchPage(),
  viewerId = 'me',
  now = PAGE_OPEN,
  member = true,
  roster = mockRoster(),
}: {
  page?: ReturnType<typeof mockMatchPage>;
  viewerId?: string;
  now?: number;
  member?: boolean;
  roster?: ReturnType<typeof mockRoster>;
} = {}) {
  const onVoted = jest.fn();
  const view = await render(
    <MatchMotm
      page={page}
      roster={member ? { status: 'ready', roster } : null}
      onRetryRoster={jest.fn()}
      viewerId={viewerId}
      onVoted={onVoted}
      now={now}
    />
  );
  return { onVoted, view };
}

describe('MatchMotm', () => {
  it('a player who played votes once for someone else', async () => {
    const { onVoted } = await show();
    expect(screen.queryByTestId('nominee-p-me')).toBeNull();
    expect(screen.queryByTestId('nominee-p-guest')).toBeNull();
    expect(screen.queryByTestId('nominee-p-maria')).toBeNull(); // didn't play
    await fireEvent.press(screen.getByTestId('nominee-p-nikos'));
    // The picked nominee takes the selected fill and reports itself selected.
    const { paletteFor } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    expect(screen.getByTestId('nominee-p-nikos').props.accessibilityState).toEqual({ selected: true });
    expect(flatStyle(screen.getByTestId('nominee-p-nikos')).backgroundColor).toBe(paletteFor('light').selectedFill);
    expect(screen.getByTestId('nominee-picked-p-nikos')).toBeTruthy();
    expect(screen.getByTestId('nominee-p-booker').props.accessibilityState).toEqual({ selected: false });
    await fireEvent.press(screen.getByText('Vote for Nikos Away'));
    expect(vote).toHaveBeenCalledWith('m1', 'p-nikos');
    expect(onVoted).toHaveBeenCalled();
  });

  it('after voting: "You voted for X", no vote buttons and no result yet', async () => {
    await show({ page: mockMatchPage({ myVote: 'p-nikos' }) });
    expect(screen.getByText('You voted for Nikos Away')).toBeTruthy();
    expect(screen.queryByTestId('cast-vote')).toBeNull();
    expect(screen.queryByText(/votes?$/)).toBeNull();
  });

  it('a second vote is refused in plain words', async () => {
    vote.mockResolvedValue({ error: { message: 'already_voted' } });
    const { onVoted } = await show();
    await fireEvent.press(screen.getByTestId('nominee-p-booker'));
    await fireEvent.press(screen.getByTestId('cast-vote'));
    expect(await screen.findByText("You've already voted.")).toBeTruthy();
    expect(onVoted).toHaveBeenCalled(); // reload to show the vote
  });

  it('voting for yourself is refused in plain words', async () => {
    vote.mockResolvedValue({ error: { message: 'cannot_vote_for_self' } });
    await show();
    await fireEvent.press(screen.getByTestId('nominee-p-booker'));
    await fireEvent.press(screen.getByTestId('cast-vote'));
    expect(await screen.findByText("You can't vote for yourself.")).toBeTruthy();
  });

  it("didn't play, or a stranger: voting is open, no buttons", async () => {
    await show({ viewerId: 'maria' });
    expect(screen.getByText(/^Players who played vote until /)).toBeTruthy();
    // QR check-in is gone (decided by Panos, 30 November): "played".
    expect(screen.getByText(/^Players who played vote until .+\.$/)).toBeTruthy();
    expect(screen.queryByText(/checked in/)).toBeNull();
    expect(screen.queryByTestId('cast-vote')).toBeNull();
  });

  it('nobody else played: "No other player to vote for."', async () => {
    const onlyMe = mockRoster().map((p) => (p.profileId === 'me' ? p : { ...p, checkedIn: false }));
    await show({ roster: onlyMe });
    expect(screen.getByText('No other player to vote for.')).toBeTruthy();
    expect(screen.queryByTestId('cast-vote')).toBeNull();
  });

  it('a stranger while open sees no result', async () => {
    await show({ viewerId: 'stranger', member: false });
    expect(screen.getByText(/^Players who played vote until /)).toBeTruthy();
  });

  it('after voting closes, ties are shared and each shows its count', async () => {
    const motm = [
      { ...mockPagePlayer('p-booker'), votes: 2 },
      { ...mockPagePlayer('p-nikos'), votes: 2 },
    ];
    await show({ page: mockMatchPage({ motm }), now: PAGE_CLOSED });
    expect(screen.getByText('Shared between 2 players')).toBeTruthy();
    expect(screen.getByText('Andreas Booker')).toBeTruthy();
    expect(screen.getByText('Nikos Away')).toBeTruthy();
    expect(screen.getAllByText('2 votes')).toHaveLength(2);
    expect(screen.queryByTestId('cast-vote')).toBeNull();
  });

  it('closed with no votes: an empty state', async () => {
    await show({ now: PAGE_CLOSED });
    expect(screen.getByText('No votes were cast.')).toBeTruthy();
  });

  it('nothing for a forfeit', async () => {
    const { view } = await show({ page: mockMatchPage({ forfeit: { side: 'b', reason: 'no_show' } }) });
    expect(view.toJSON()).toBeNull();
  });

  // S22: the man of the match opens their profile; a guest winner doesn't.
  it('a winner opens their profile; a guest winner is not a button', async () => {
    const motm = [
      { ...mockPagePlayer('p-nikos'), votes: 3 },
      { ...mockPagePlayer('p-guest'), votes: 3 },
    ];
    await show({ page: mockMatchPage({ motm }), now: PAGE_CLOSED });
    const nikos = mockPagePlayer('p-nikos').profileId as string;
    await fireEvent.press(screen.getByTestId(`match-motm-winner-${nikos}`));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: nikos } });
    expect(mockPagePlayer('p-guest').profileId).toBeNull();
    const guest = screen.getByTestId('match-motm-winner-guest-p-guest');
    await fireEvent.press(guest);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
