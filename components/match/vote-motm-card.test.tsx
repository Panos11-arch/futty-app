import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { VoteMotmCard, voteLine } from '@/components/match/vote-motm-card';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('VoteMotmCard (decided by Panos, 30 November)', () => {
  it('"Vote for man of the match" and its line; Vote opens the vote', async () => {
    await render(<VoteMotmCard matchId="m1" line="Bibs v Non-bibs · Sun 29 Nov · 19:00" testID="card" />);
    expect(screen.getByText('Vote for man of the match')).toBeTruthy();
    expect(screen.getByText('Bibs v Non-bibs · Sun 29 Nov · 19:00')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-vote'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/after-game', params: { id: 'm1' } });
  });

  it('the line: the sides and the kickoff in Cyprus time', () => {
    expect(voteLine({ labelA: 'Bibs', labelB: 'Non-bibs', kickoffAt: '2026-11-29T17:00:00.000Z' })).toBe(
      'Bibs v Non-bibs · Sun 29 Nov · 19:00'
    );
  });
});
