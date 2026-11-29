import { render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { Avatar, initials } from '@/components/ui/avatar';
import { flatStyle, loadWithFile } from '@/components/ui/test-utils';
import { colors, kitColours } from '@/constants/futty-theme';
import { ILLUSTRATION_SVGS } from '@/assets/avatars/illustrations';
import {
  PLAYER_BODY_SVG,
  PLAYER_FACE_SVG,
  PLAYER_FACIAL_HAIR_SVGS,
  PLAYER_HAIR_HEX,
  PLAYER_HAIR_SVGS,
  PLAYER_SKIN_HEX,
} from '@/assets/avatars/player-parts';
import { avatarKit, avatarLook } from '@/lib/avatar';
import { KIT_PATTERNS, type PlayerAvatar } from '@/lib/avatar-player';

// The shirt's <Svg> and <Path> as plain views that keep the props they were
// drawn with, so the test reads the fill and outline as the avatar set them.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    Path: (props: object) => React.createElement(View, props),
    SvgXml: (props: object) => React.createElement(View, props),
  };
});

loadWithFile(Image);

describe('initials', () => {
  it.each([
    ['Andreas Georgiou', 'AG'],
    ['nicosia five a side arena', 'NF'],
    ['Marios', 'M'],
    ['  ', ''],
  ])('%s -> %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe('Avatar', () => {
  it('shows initials without a photo', async () => {
    await render(<Avatar name="Eleni Kyriakou" />);
    expect(screen.getByText('EK')).toBeTruthy();
    expect(screen.getByLabelText('Eleni Kyriakou')).toBeTruthy();
  });

  it('shows the photo when there is one', async () => {
    await render(<Avatar name="Eleni Kyriakou" photoUrl="https://example.com/e.jpg" />);
    expect(screen.queryByText('EK')).toBeNull();
    expect(screen.getByTestId('avatar-photo')).toBeTruthy();
  });
});

describe('Avatar with a kit (A12)', () => {
  it('draws the kit shirt with the number instead of initials', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ colour: 'kitRed', number: 10 }} />);
    expect(screen.getByTestId('avatar-kit')).toBeTruthy();
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.queryByText('EK')).toBeNull();
    expect(screen.getByLabelText('Eleni Kyriakou, shirt 10')).toBeTruthy();
  });

  it('fills the shirt with the kit token and the number with its label colour', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ colour: 'kitYellow', number: 7 }} />);
    expect(screen.getByTestId('avatar-kit-shirt').props.fill).toBe(kitColours.kitYellow.shirt);
    expect(flatStyle(screen.getByText('7')).color).toBe(kitColours.kitYellow.label);
  });

  it('outlines the white shirt so it shows on a light background', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ colour: 'kitWhite', number: 1 }} />);
    expect(screen.getByTestId('avatar-kit-shirt').props.stroke).toBe(colors.border);
  });

  it('shows initials when there is no kit', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={null} />);
    expect(screen.getByText('EK')).toBeTruthy();
    expect(screen.queryByTestId('avatar-kit')).toBeNull();
  });
});

describe('avatarKit', () => {
  it('reads a kit row', () => {
    expect(avatarKit({ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 9 })).toEqual({
      colour: 'kitBlue',
      number: 9,
    });
  });

  it.each([
    [{ avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null }],
    [{ avatar_style: 'kit', avatar_kit_colour: null, avatar_number: 9 }],
    [{ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: null }],
    [{ avatar_style: 'kit', avatar_kit_colour: 'kitPurple', avatar_number: 9 }],
    [{ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 100 }],
    [{}],
    [null],
  ])('falls back to initials for %j', (row) => {
    expect(avatarKit(row)).toBeNull();
  });
});

describe('Avatar with an illustration (S18)', () => {
  it('draws the bundled drawing instead of initials', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ illustration: 'avatar-07' }} size={56} />);
    const art = screen.getByTestId('avatar-illustration');
    expect(art.props.xml).toBe(ILLUSTRATION_SVGS['avatar-07']);
    expect(art.props.width).toBe(56);
    expect(art.props.height).toBe(56);
    expect(screen.queryByText('EK')).toBeNull();
    expect(screen.queryByTestId('avatar-kit')).toBeNull();
    // Screen readers hear the name, as for initials.
    expect(screen.getByLabelText('Eleni Kyriakou')).toBeTruthy();
  });

  it('prefers a photo when there is one', async () => {
    await render(<Avatar name="Eleni Kyriakou" photoUrl="https://example.com/e.jpg" kit={{ illustration: 'avatar-07' }} />);
    expect(screen.getByTestId('avatar-photo')).toBeTruthy();
    expect(screen.queryByTestId('avatar-illustration')).toBeNull();
  });
});

describe('avatarLook', () => {
  it('reads a kit row as the kit', () => {
    expect(avatarLook({ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 9 })).toEqual({
      colour: 'kitBlue',
      number: 9,
    });
  });

  it('reads an illustration row as the illustration', () => {
    expect(avatarLook({ avatar_style: 'illustration', avatar_illustration: 'avatar-48' })).toEqual({
      illustration: 'avatar-48',
    });
  });

  it.each([
    [{ avatar_style: 'illustration', avatar_illustration: null }],
    [{ avatar_style: 'illustration', avatar_illustration: 'avatar-49' }],
    [{ avatar_style: 'illustration' }],
    [{ avatar_style: 'initials', avatar_illustration: 'avatar-01' }],
    [{ avatar_style: 'kit', avatar_kit_colour: null, avatar_number: 9, avatar_illustration: 'avatar-01' }],
    [{}],
    [null],
    [undefined],
  ])('falls back to initials for %j', (row) => {
    expect(avatarLook(row)).toBeNull();
  });
});

describe('Avatar as a footballer (S18b)', () => {
  const player: PlayerAvatar = {
    skin: 'tone4',
    hair: 'shortCurly',
    hairColour: 'auburn',
    facialHair: 'beardLight',
    primary: 'kitBlue',
    secondary: 'kitYellow',
    pattern: 'stripes',
    number: 23,
  };
  const xmlOf = () => screen.getByTestId('avatar-player').props.xml as string;

  it('draws the face and kit instead of initials, and says the number', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={88} />);
    expect(screen.getByTestId('avatar-player')).toBeTruthy();
    expect(screen.queryByText('EK')).toBeNull();
    expect(screen.queryByTestId('avatar-kit')).toBeNull();
    expect(screen.queryByTestId('avatar-illustration')).toBeNull();
    expect(screen.getByLabelText('Eleni Kyriakou, shirt 23')).toBeTruthy();
  });

  it('fills the face in the chosen skin and hair colours, with the chosen hair and facial hair', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={56} />);
    const xml = xmlOf();
    const fill = (svg: string) => svg.split('__HAIR__').join(PLAYER_HAIR_HEX.auburn);
    expect(xml).toContain(PLAYER_BODY_SVG.split('__SKIN__').join(PLAYER_SKIN_HEX.tone4));
    expect(xml).toContain(PLAYER_FACE_SVG);
    expect(xml).toContain(fill(PLAYER_HAIR_SVGS.shortCurly));
    expect(xml).toContain(fill(PLAYER_FACIAL_HAIR_SVGS.beardLight));
    expect(xml).not.toContain('__');
    expect(screen.getByTestId('avatar-player').props.width).toBe(56);
    expect(screen.getByTestId('avatar-player').props.height).toBe(56);
  });

  it('draws no hair or facial hair when none is chosen', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: { ...player, hair: 'none', facialHair: 'none' } }} />);
    const xml = xmlOf();
    expect(xml).not.toContain(PLAYER_HAIR_HEX.auburn);
    expect(xml).toContain(PLAYER_FACE_SVG);
  });

  it.each(KIT_PATTERNS)('draws the %s pattern in the second colour on the shirt colour', async (pattern) => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: { ...player, pattern } }} />);
    const xml = xmlOf();
    expect(xml).toContain(`id="avatar-kit-${pattern}"`);
    for (const other of KIT_PATTERNS.filter((p) => p !== pattern)) {
      expect(xml).not.toContain(`id="avatar-kit-${other}"`);
    }
    expect(xml).toContain(`fill="${kitColours.kitBlue.shirt}"`);
    // The collar is in the second colour; a pattern other than plain uses it too.
    const uses = xml.split(kitColours.kitYellow.shirt).length - 1;
    expect(uses).toBe(pattern === 'plain' ? 1 : 2);
  });

  it('never writes a name on the shirt', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={132} />);
    expect(xmlOf()).not.toMatch(/<text/i);
    expect(xmlOf()).not.toContain('Eleni');
    expect(screen.queryByText('Eleni Kyriakou')).toBeNull();
  });

  it('shows the number on the chest in the shirt label colour when the avatar is big enough', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={88} />);
    expect(flatStyle(screen.getByText('23')).color).toBe(kitColours.kitBlue.label);
  });

  it.each(KIT_PATTERNS.filter((p) => p !== 'plain'))(
    'puts the number on a plain panel in the shirt colour over %s',
    async (pattern) => {
      await render(<Avatar name="Eleni Kyriakou" kit={{ player: { ...player, pattern } }} size={88} />);
      expect(xmlOf()).toContain(`id="avatar-kit-number-panel" fill="${kitColours.kitBlue.shirt}"`);
    },
  );

  it('needs no number panel on a plain shirt or where the number is left off', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: { ...player, pattern: 'plain' } }} size={88} />);
    expect(xmlOf()).not.toContain('avatar-kit-number-panel');
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={40} />);
    expect(xmlOf()).not.toContain('avatar-kit-number-panel');
  });

  it('leaves the number off a small avatar, where it would not fit, but still says it', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player }} size={40} />);
    expect(screen.queryByText('23')).toBeNull();
    expect(screen.getByLabelText('Eleni Kyriakou, shirt 23')).toBeTruthy();
  });

  it('outlines a white shirt so it shows on a light background', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: { ...player, primary: 'kitWhite' } }} />);
    expect(xmlOf()).toContain(`stroke="${colors.border}"`);
  });

  it.each([
    ['an unknown hair style', { hair: 'hat' }],
    ['an unknown skin tone', { skin: 'tone9' }],
    ['an unknown pattern', { pattern: 'checks' }],
    ['an unknown shirt colour', { primary: 'kitPurple' }],
    ['a shirt number out of range', { number: 100 }],
    ['a missing hair colour', { hairColour: undefined }],
  ])('falls back to initials for %s', async (_, change) => {
    const bad = { ...player, ...change } as unknown as PlayerAvatar;
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: bad }} />);
    expect(screen.getByText('EK')).toBeTruthy();
    expect(screen.queryByTestId('avatar-player')).toBeNull();
    expect(screen.getByLabelText('Eleni Kyriakou')).toBeTruthy();
  });

  it('falls back to initials when the choices are missing', async () => {
    await render(<Avatar name="Eleni Kyriakou" kit={{ player: null as unknown as PlayerAvatar }} />);
    expect(screen.getByText('EK')).toBeTruthy();
    expect(screen.getByLabelText('Eleni Kyriakou')).toBeTruthy();
  });

  it('prefers a photo when there is one', async () => {
    await render(<Avatar name="Eleni Kyriakou" photoUrl="https://example.com/e.jpg" kit={{ player }} />);
    expect(screen.getByTestId('avatar-photo')).toBeTruthy();
    expect(screen.queryByTestId('avatar-player')).toBeNull();
  });
});
