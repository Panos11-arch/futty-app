import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
  INITIALS_FIELDS,
  KIT_PATTERN_LABELS,
  PLAYER_FACIAL_HAIR_LABELS,
  PLAYER_HAIR_COLOUR_LABELS,
  PLAYER_HAIR_LABELS,
  PLAYER_SKIN_LABELS,
  defaultPlayerAvatar,
  parsePlayerAvatar,
  playerAvatarFields,
  type PlayerAvatar,
} from '@/lib/avatar-player';
import { avatarLook } from '@/lib/avatar';

/** The S18b migration, which checks the stored choices on the server. */
function migrationSql(suffix: string): string {
  const dir = join(__dirname, '..', 'supabase', 'migrations');
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  if (!file) throw new Error(`${suffix} not found`);
  return readFileSync(join(dir, file), 'utf8');
}

/** The quoted values in `(avatar_player ->> 'key') in (...)`, in order. */
function serverList(sql: string, key: string): string[] {
  const m = new RegExp(`\\(avatar_player ->> '${key}'\\) in \\(([^)]*)\\)`).exec(sql);
  if (!m) throw new Error(`no server list for ${key}`);
  return [...m[1].matchAll(/'([^']*)'/g)].map((v) => v[1]);
}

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

describe('the server checks exactly the allowed lists', () => {
  const sql = migrationSql('_match_s18b_avatar_player.sql');

  // avatar_player holds every choice but the shirt colour and number, which reuse avatar_kit_colour and avatar_number.
  const STORED_KEYS = ['skin', 'hair', 'hairColour', 'facialHair', 'secondary', 'pattern'];

  it.each([
    ['skin', PLAYER_SKIN_TONES],
    ['hair', PLAYER_HAIR_STYLES],
    ['hairColour', PLAYER_HAIR_COLOURS],
    ['facialHair', PLAYER_FACIAL_HAIR],
    ['secondary', KIT_COLOUR_NAMES],
    ['pattern', KIT_PATTERNS],
  ])('%s', (key, list) => {
    expect(serverList(sql, key)).toEqual([...list]);
  });

  it('stores exactly the face, second colour and pattern, with no other keys', () => {
    const keyLists = [...sql.matchAll(/avatar_player (?:\?&|-) array\[([^\]]*)\]/g)].map((m) =>
      [...m[1].matchAll(/'([^']*)'/g)].map((v) => v[1])
    );
    expect(keyLists).toEqual([STORED_KEYS, STORED_KEYS]);
    const choiceKeys: (keyof PlayerAvatar)[] = ['primary', 'number', ...(STORED_KEYS as (keyof PlayerAvatar)[])];
    expect(choiceKeys.sort()).toEqual(Object.keys(valid).sort());
  });

  it('checks the shirt colour against the same kit colours', () => {
    const kit = /profiles_avatar_kit_colour_check\s+check \(avatar_kit_colour in \(([^)]*)\)\)/.exec(
      migrationSql('_pay_profile_avatar.sql')
    );
    expect([...kit![1].matchAll(/'([^']*)'/g)].map((v) => v[1])).toEqual([...KIT_COLOUR_NAMES]);
  });

  it('refuses facial hair other than none for under-18s', () => {
    expect(PLAYER_FACIAL_HAIR[0]).toBe('none');
    expect(sql).toMatch(/\(new\.avatar_player ->> 'facialHair'\) is not distinct from 'none'/);
    expect(sql).toMatch(/not public\.is_minor_dob\(new\.date_of_birth\)/);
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

describe('builder labels', () => {
  it.each([
    ['skin tones', PLAYER_SKIN_LABELS, PLAYER_SKIN_TONES],
    ['hair styles', PLAYER_HAIR_LABELS, PLAYER_HAIR_STYLES],
    ['hair colours', PLAYER_HAIR_COLOUR_LABELS, PLAYER_HAIR_COLOURS],
    ['facial hair', PLAYER_FACIAL_HAIR_LABELS, PLAYER_FACIAL_HAIR],
    ['patterns', KIT_PATTERN_LABELS, KIT_PATTERNS],
  ])('%s: one short, different label for every value', (_, labels, list) => {
    expect(Object.keys(labels).sort()).toEqual([...list].sort());
    const values = Object.values(labels) as string[];
    expect(new Set(values).size).toBe(values.length);
    for (const label of values) {
      expect(label.length).toBeGreaterThan(0);
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });

  it('names the patterns', () => {
    expect(KIT_PATTERN_LABELS).toEqual({ plain: 'Plain', stripes: 'Stripes', hoops: 'Hoops', halves: 'Halves', sash: 'Sash' });
  });
});

describe('defaultPlayerAvatar', () => {
  const fresh = { skin: 'tone3', hair: 'shortFlat', hairColour: 'brownDark', facialHair: 'none', pattern: 'plain' };

  it('starts a new footballer from the saved kit colour and number', () => {
    expect(defaultPlayerAvatar({ avatar_style: 'kit', avatar_kit_colour: 'kitBlue', avatar_number: 9 })).toEqual({
      ...fresh,
      primary: 'kitBlue',
      secondary: 'kitWhite',
      number: 9,
    });
  });

  it('falls back to the first kit colour and number 10', () => {
    for (const row of [null, undefined, { avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null }]) {
      expect(defaultPlayerAvatar(row)).toEqual({ ...fresh, primary: KIT_COLOUR_NAMES[0], secondary: 'kitWhite', number: 10 });
    }
  });

  it('ignores a saved colour or number off the lists', () => {
    expect(defaultPlayerAvatar({ avatar_style: 'kit', avatar_kit_colour: 'kitPurple', avatar_number: 100 })).toEqual({
      ...fresh,
      primary: KIT_COLOUR_NAMES[0],
      secondary: 'kitWhite',
      number: 10,
    });
  });

  it('never gives a white shirt a white second colour', () => {
    expect(defaultPlayerAvatar({ avatar_style: 'kit', avatar_kit_colour: 'kitWhite', avatar_number: 1 }).secondary).toBe(
      'kitBlack'
    );
  });

  it('starts from a saved footballer as it is', () => {
    const row = {
      avatar_style: 'player',
      avatar_kit_colour: 'kitRed',
      avatar_number: 10,
      avatar_player: { skin: 'tone3', hair: 'shortFlat', hairColour: 'black', facialHair: 'none', secondary: 'kitWhite', pattern: 'stripes' },
    };
    expect(defaultPlayerAvatar(row)).toEqual(valid);
  });
});

describe('playerAvatarFields', () => {
  it('stores the shirt colour and number in the kit columns and the six other choices in avatar_player', () => {
    expect(playerAvatarFields(valid)).toEqual({
      avatar_style: 'player',
      avatar_kit_colour: 'kitRed',
      avatar_number: 10,
      avatar_illustration: null,
      avatar_player: { skin: 'tone3', hair: 'shortFlat', hairColour: 'black', facialHair: 'none', secondary: 'kitWhite', pattern: 'stripes' },
    });
  });

  it('round-trips through avatarLook', () => {
    expect(avatarLook(playerAvatarFields(valid))).toEqual({ player: valid });
  });
});

describe('INITIALS_FIELDS', () => {
  it('clears every look column', () => {
    expect(INITIALS_FIELDS).toEqual({
      avatar_style: 'initials',
      avatar_kit_colour: null,
      avatar_number: null,
      avatar_illustration: null,
      avatar_player: null,
    });
  });
});
