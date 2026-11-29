// S18b: the player's own row and another player's public row carry the
// footballer choices (avatar_player), so the avatar draws everywhere.
import { publicProfileAsProfile, type PublicProfile } from '@/lib/use-profile';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const choices = { skin: 'tone5', hair: 'curly', hairColour: 'brown', facialHair: 'none', secondary: 'kitWhite', pattern: 'plain' } as const;
const pub: PublicProfile = {
  id: 'p1',
  username: 'eleni',
  full_name: 'Eleni K',
  city: null,
  position: null,
  preferred_foot: null,
  xp: 0,
  played: 0,
  won: 0,
  drawn: 0,
  lost: 0,
  goals: 0,
  avatar_style: 'player',
  avatar_kit_colour: 'kitOrange',
  avatar_number: 14,
  avatar_illustration: null,
  avatar_player: choices,
};

describe('publicProfileAsProfile', () => {
  it('keeps the footballer choices', () => {
    const p = publicProfileAsProfile(pub);
    expect(p.avatar_style).toBe('player');
    expect(p.avatar_player).toEqual(choices);
    expect(p.avatar_kit_colour).toBe('kitOrange');
    expect(p.avatar_number).toBe(14);
  });

  it('has no choices when the server sent none', () => {
    expect(publicProfileAsProfile({ ...pub, avatar_style: 'initials', avatar_player: undefined as never }).avatar_player).toBeNull();
  });
});
