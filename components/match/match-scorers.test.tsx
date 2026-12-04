import { fireEvent, render, screen } from '@testing-library/react-native';

import { MatchScorers } from '@/components/match/match-scorers';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => mockPush.mockReset());

describe('MatchScorers (read-only, S13B)', () => {
  it('no goals: one line', async () => {
    await render(<MatchScorers page={mockMatchPage()} />);
    expect(screen.getByText('No scorers yet')).toBeTruthy();
  });

  it("each side's scorers with their goals, own goals last, and assisters with their assists", async () => {
    const booker = mockPagePlayer('p-booker');
    const me = mockPagePlayer('p-me');
    const nikos = mockPagePlayer('p-nikos');
    await render(
      <MatchScorers
        page={mockMatchPage({
          goals: [
            { side: 'a', scorer: null, assist: null },
            { side: 'a', scorer: booker, assist: null },
            { side: 'a', scorer: booker, assist: me },
            { side: 'b', scorer: nikos, assist: null },
          ],
          assists: [{ ...me, side: 'a', assists: 1 }],
        })}
      />
    );
    expect(screen.getByTestId('scorer-p-booker')).toHaveTextContent(/Andreas\ Booker2$/);
    expect(screen.getByTestId('scorer-own')).toHaveTextContent(/Own\ goal1$/);
    // An older paired assist and a S13B tally add up.
    expect(screen.getByTestId('assister-p-me')).toHaveTextContent(/Me\ Player2$/);
    expect(screen.getByTestId('scorers-b')).toHaveTextContent(/^Non-bibs.*Nikos Away1$/);
    // Scorers are pill rows with a circle in front; the count is a night pill.
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    expect(flatStyle(screen.getByTestId('scorer-p-booker'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: paletteFor('light').canvas });
  });

  it('a name opens the player profile; an own goal has none', async () => {
    await render(
      <MatchScorers page={mockMatchPage({ goals: [{ side: 'b', scorer: mockPagePlayer('p-nikos'), assist: null }] })} />
    );
    await fireEvent.press(screen.getByTestId('scorer-p-nikos'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'nikos' } });
  });

  // S22: a named side opens its team page; Bibs / Non-bibs (a pickup) never do.
  it('a named side opens its team page', async () => {
    await render(
      <MatchScorers
        page={mockMatchPage({
          kind: 'named',
          sides: [
            { side: 'a', label: 'Kato United', teamId: 't-kato', score: 2 },
            { side: 'b', label: 'Paphos 5', teamId: 't-paphos', score: 1 },
          ],
          goals: [{ side: 'a', scorer: mockPagePlayer('p-booker'), assist: null }],
        })}
      />
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Kato United, open team' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't-kato' } });
    expect(screen.getByTestId('scorers-team-a')).toBeTruthy();
  });

  it('pickup sides (Bibs / Non-bibs) are plain text', async () => {
    await render(
      <MatchScorers page={mockMatchPage({ goals: [{ side: 'a', scorer: mockPagePlayer('p-booker'), assist: null }] })} />
    );
    expect(screen.getByText('Bibs')).toBeTruthy();
    expect(screen.queryByTestId('scorers-team-a')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bibs, open team' })).toBeNull();
  });

  it('a guest scorer is not a button', async () => {
    await render(
      <MatchScorers
        page={mockMatchPage({
          goals: [{ side: 'a', scorer: { ...mockPagePlayer('p-guest'), profileId: null, guestName: 'Guest Gus' }, assist: null }],
        })}
      />
    );
    await fireEvent.press(screen.getByTestId('scorer-p-guest'));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
