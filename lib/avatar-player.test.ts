import {
  PLAYER_BODY_SVG,
  PLAYER_FACE_SVG,
  PLAYER_FACIAL_HAIR_SVGS,
  PLAYER_HAIR_HEX,
  PLAYER_HAIR_SVGS,
  PLAYER_SKIN_HEX,
} from '@/assets/avatars/player-parts';
import { KIT_COLOUR_NAMES } from '@/constants/futty-theme';
import {
  KIT_PATTERNS,
  PLAYER_FACIAL_HAIR,
  PLAYER_HAIR_COLOURS,
  PLAYER_HAIR_STYLES,
  PLAYER_SKIN_TONES,
  parsePlayerAvatar,
  type PlayerAvatar,
} from '@/lib/avatar-player';

const valid: PlayerAvatar = {
  skin: 'tone3',
  hair: 'shortFlat',
  hairColour: 'black',
  facialHair: 'none',
  primary: 'kitRed',
  secondary: 'kitWhite',
  pattern: 'stripes',
  number: 10,
};

describe('the bundled parts match the allowed lists', () => {
  // The server (S18b PR 2) accepts exactly these lists; every value must have a drawing and no drawing may be unlisted.
  it.each([
    ['skin tones', PLAYER_SKIN_HEX, PLAYER_SKIN_TONES],
    ['hair colours', PLAYER_HAIR_HEX, PLAYER_HAIR_COLOURS],
    ['hair styles', PLAYER_HAIR_SVGS, PLAYER_HAIR_STYLES],
    ['facial hair', PLAYER_FACIAL_HAIR_SVGS, PLAYER_FACIAL_HAIR],
  ])('%s', (_, parts, list) => {
    expect(Object.keys(parts).sort()).toEqual([...list].sort());
  });

  it('has no duplicates in a list', () => {
    for (const list of [PLAYER_SKIN_TONES, PLAYER_HAIR_STYLES, PLAYER_HAIR_COLOURS, PLAYER_FACIAL_HAIR, KIT_PATTERNS]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('uses six-digit colours', () => {
    for (const hex of [...Object.values(PLAYER_SKIN_HEX), ...Object.values(PLAYER_HAIR_HEX)]) {
      expect(hex).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('draws the head in the skin colour, and hair and facial hair in the hair colour', () => {
    expect(PLAYER_BODY_SVG).toContain('__SKIN__');
    for (const [name, svg] of Object.entries({ ...PLAYER_HAIR_SVGS, ...PLAYER_FACIAL_HAIR_SVGS })) {
      if (name === 'none') expect(svg).toBe('');
      else expect(svg).toContain('__HAIR__');
    }
  });

  it('has the same friendly face for everyone, with no clothing part', () => {
    expect(PLAYER_FACE_SVG.length).toBeGreaterThan(0);
    expect(PLAYER_FACE_SVG).not.toContain('__');
    expect(PLAYER_BODY_SVG).not.toContain('translate(0 170)');
  });

  it('loads nothing from the network', () => {
    const all = [PLAYER_BODY_SVG, PLAYER_FACE_SVG, ...Object.values(PLAYER_HAIR_SVGS), ...Object.values(PLAYER_FACIAL_HAIR_SVGS)];
    for (const svg of all) {
      expect(svg).not.toMatch(/https?:|href=|<image/i);
    }
  });
});

describe('KIT_PATTERNS', () => {
  it('is plain, stripes, hoops, halves and sash', () => {
    expect(KIT_PATTERNS).toEqual(['plain', 'stripes', 'hoops', 'halves', 'sash']);
  });
});

describe('parsePlayerAvatar', () => {
  it('reads valid choices', () => {
    expect(parsePlayerAvatar(valid)).toEqual(valid);
  });

  it('keeps only the choices', () => {
    expect(parsePlayerAvatar({ ...valid, name: 'Real Player FC', crest: 'x' })).toEqual(valid);
  });

  it('accepts every listed value', () => {
    for (const skin of PLAYER_SKIN_TONES) expect(parsePlayerAvatar({ ...valid, skin })).not.toBeNull();
    for (const hair of PLAYER_HAIR_STYLES) expect(parsePlayerAvatar({ ...valid, hair })).not.toBeNull();
    for (const hairColour of PLAYER_HAIR_COLOURS) expect(parsePlayerAvatar({ ...valid, hairColour })).not.toBeNull();
    for (const facialHair of PLAYER_FACIAL_HAIR) expect(parsePlayerAvatar({ ...valid, facialHair })).not.toBeNull();
    for (const pattern of KIT_PATTERNS) expect(parsePlayerAvatar({ ...valid, pattern })).not.toBeNull();
    for (const primary of KIT_COLOUR_NAMES) expect(parsePlayerAvatar({ ...valid, primary, secondary: primary })).not.toBeNull();
  });

  it.each([
    ['an unknown skin tone', { skin: 'tone6' }],
    ['a hat', { hair: 'hat' }],
    ['a hijab', { hair: 'hijab' }],
    ['an unknown hair colour', { hairColour: 'green' }],
    ['an unknown facial hair', { facialHair: 'goatee' }],
    ['an unknown shirt colour', { primary: 'kitPurple' }],
    ['an unknown second colour', { secondary: '#FF0000' }],
    ['an unknown pattern', { pattern: 'checks' }],
    ['shirt number 0', { number: 0 }],
    ['shirt number 100', { number: 100 }],
    ['a fractional number', { number: 7.5 }],
    ['a number as text', { number: '7' }],
    ['a missing skin tone', { skin: undefined }],
    ['a missing number', { number: null }],
  ])('refuses %s', (_, change) => {
    expect(parsePlayerAvatar({ ...valid, ...change })).toBeNull();
  });

  it.each([[null], [undefined], ['player'], [42], [[]], [{}]])('refuses %j', (value) => {
    expect(parsePlayerAvatar(value)).toBeNull();
  });

  it('accepts shirt numbers 1 and 99', () => {
    expect(parsePlayerAvatar({ ...valid, number: 1 })?.number).toBe(1);
    expect(parsePlayerAvatar({ ...valid, number: 99 })?.number).toBe(99);
  });
});
