// The keyboard sweep: the "Add a player" username box. Its return key reads
// Search, closes the keyboard and looks the username up (then invites them),
// as the box always did on submit.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';

import { AddPlayerRow } from '@/components/add-player-row';

const mockFind = jest.fn();
const mockInvite = jest.fn();
jest.mock('@/lib/teams', () => ({
  findProfileByUsername: (...a: unknown[]) => mockFind(...a),
  inviteTeamMember: (...a: unknown[]) => mockInvite(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/community', () => ({ searchPlayers: jest.fn(() => Promise.resolve({ data: [], error: null })) }));
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));
jest.mock('@/lib/invites', () => ({ describeInviteError: () => 'Couldn’t invite.' }));

describe('AddPlayerRow and the keyboard', () => {
  it('Search closes the keyboard and invites the username typed', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    try {
      mockFind.mockResolvedValue({ data: [{ id: 'u1', username: 'maria' }], error: null });
      mockInvite.mockResolvedValue({ error: null });
      const onAdded = jest.fn();
      await render(
        <AddPlayerRow teamId="t1" teamName="Lions" inviterUsername="me" role="player" remaining={3} onAdded={onAdded} />,
      );
      const field = screen.getByPlaceholderText('Their username');
      expect(field.props.returnKeyType).toBe('search');
      expect(field.props.submitBehavior).toBe('blurAndSubmit');
      await fireEvent.changeText(field, 'maria');
      await fireEvent(field, 'submitEditing');
      expect(dismiss).toHaveBeenCalled();
      expect(await screen.findByText('Invite sent to maria.')).toBeTruthy();
      expect(mockFind).toHaveBeenCalledWith('maria');
      expect(mockInvite).toHaveBeenCalledWith('t1', 'u1', 'player');
      expect(onAdded).toHaveBeenCalledWith('maria');
    } finally {
      dismiss.mockRestore();
    }
  });
});
