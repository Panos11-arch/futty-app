// S18b: avatarLook reads a 'player' row: the shirt colour and number from
// avatar_kit_colour and avatar_number, the other six choices from
// avatar_player (as the server stores them, match_s18b_avatar_player).
import { avatarLook } from '@/lib/avatar';

const stored = {
  skin: 'tone2',
  hair: 'dreads',
  hairColour: 'auburn',
  facialHair: 'beardLight',
  secondary: 'kitWhite',
  pattern: 'hoops',
};
const row = { avatar_style: 'player', avatar_kit_colour: 'kitGreen', avatar_number: 7, avatar_illustration: null, avatar_player: stored };

describe('avatarLook for a footballer (S18b)', () => {
  it('merges the shirt colour and number into the choices', () => {
    expect(avatarLook(row)).toEqual({ player: { ...stored, primary: 'kitGreen', number: 7 } });
  });

  it.each([
    ['no choices', { avatar_player: null }],
    ['choices that are not an object', { avatar_player: 'tone1' }],
    ['a missing choice', { avatar_player: { ...stored, pattern: undefined } }],
    ['a choice off the list', { avatar_player: { ...stored, hair: 'hat' } }],
    ['no shirt colour', { avatar_kit_colour: null }],
    ['an unknown shirt colour', { avatar_kit_colour: 'kitPurple' }],
    ['no number', { avatar_number: null }],
    ['number 100', { avatar_number: 100 }],
  ])('shows initials for %s', (_, change) => {
    expect(avatarLook({ ...row, ...change })).toBeNull();
  });

  it('the stored colour and number win over keys of the same name in the choices', () => {
    expect(avatarLook({ ...row, avatar_player: { ...stored, primary: 'kitRed', number: 99 } })).toEqual({
      player: { ...stored, primary: 'kitGreen', number: 7 },
    });
  });

  it('ignores the choices on other styles', () => {
    expect(avatarLook({ ...row, avatar_style: 'kit' })).toEqual({ colour: 'kitGreen', number: 7 });
    expect(avatarLook({ ...row, avatar_style: 'initials' })).toBeNull();
    expect(avatarLook({ ...row, avatar_style: 'illustration', avatar_illustration: 'avatar-01' })).toEqual({
      illustration: 'avatar-01',
    });
  });
});
