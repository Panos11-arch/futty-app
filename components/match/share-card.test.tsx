// A6: each card shows get_match_page's data unchanged (05-product section 6).
// A6b: hat-trick and Team of the Week cards; on every card, the Book on Futty
// QR (exactly https://futty.app) and nothing in Instagram's top and bottom
// 250 px.
// Share cards (Panos, 11 December): the Futty Night look, fixed whatever the
// phone's mode: the canvas, the Futty logo left of the wordmark, a pill in the
// card's feature colour, a night panel, both team avatars with a ring in the
// kit colour, the man of the match on a surface strip, and the QR dark on a
// white square so it scans. Every colour is a token.
import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';
import transformMatrixIntoPath from 'react-native-qrcode-svg/src/transformMatrixIntoPath';

import {
  BAND_TOP,
  CARD,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  HatTrickCard,
  MotmCard,
  QR_CODE_SIZE,
  QR_SIZE,
  ResultCard,
  SAFE_BOTTOM,
  SAFE_TOP,
  TotwPlayerCard,
  TotwTeamCard,
  wrapName,
} from '@/components/match/share-card';
import { darkPalette, kitColours, lightPalette, type } from '@/constants/futty-theme';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';
import {
  shareCardData,
  type HatTrickCardData,
  type ShareCardData,
  type TotwPlayerCardData,
  type TotwTeamCardData,
} from '@/lib/match/share-card';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// The card's <Svg> and its shapes as plain views that keep the props they
// were drawn with, so the test reads the words, fills and places as the card set them.
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const actual = jest.requireActual<typeof import('react-native-svg')>('react-native-svg');
  const view = (props: object) => React.createElement(View, props);
  return {
    ...actual,
    __esModule: true,
    default: view,
    Text: (props: object) => React.createElement(Text, props),
    G: view,
    Path: view,
    Rect: view,
    Circle: view,
  };
});

const C = darkPalette;
const LOGO_MARK = require('@/assets/images/logo-mark.png');

const booker = mockPagePlayer('p-booker').name!;
const nikos = mockPagePlayer('p-nikos').name!;

function data(overrides: Parameters<typeof mockMatchPage>[0] = {}): ShareCardData {
  return shareCardData(
    mockMatchPage({
      sides: [
        { side: 'a', label: 'Limassol Lions', teamId: 't1', score: 3, kitColour: 'kitRed' },
        { side: 'b', label: 'Nicosia Nomads', teamId: 't2', score: 1, kitColour: 'kitSky' },
      ],
      goals: [
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
        { side: 'b', scorer: mockPagePlayer('p-nikos'), assist: null },
        { side: 'a', scorer: null, assist: null },
        { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
      ],
      motm: [{ ...mockPagePlayer('p-booker'), votes: 4 }],
      ...overrides,
    }),
  )!;
}

const PICKUP = (): ShareCardData =>
  data({
    sides: [
      { side: 'a', label: 'Bibs', teamId: null, score: 2 },
      { side: 'b', label: 'Non-bibs', teamId: null, score: 1 },
    ],
  });

const HAT_TRICK: HatTrickCardData = {
  matchId: 'm1',
  name: 'Kostas',
  goals: 3,
  a: { label: 'Limassol Lions', score: 4 },
  b: { label: 'Nicosia Nomads', score: 1 },
  venue: 'Nuevo Campo',
  venueId: 'v1',
  date: 'Sat 14 Nov · 19:00',
};

const TOTW_PLAYER: TotwPlayerCardData = { name: 'Nikos', format: '5-a-side', week: '16–22 Nov', area: 'Limassol', venueId: null };

// An 11-a-side team, the most lines a card holds. "Nikos" is an under-18:
// the server sends his first name only.
const TOTW_TEAM: TotwTeamCardData = {
  format: '11-a-side',
  week: '16–22 Nov',
  area: 'Limassol',
  venueId: null,
  rows: [
    ['Kostas Ioannou'],
    ['Chris Pappas', 'Andreas Georgiou', 'Stelios Michael', 'Marios Constantinou'],
    ['Panos Alepis', 'Dimitris Kyriakou', 'Anghelo George', 'Giorgos Christou'],
    ['Nikos', 'Savvas Antoniou'],
  ],
};

/** The card's elements with this testID, as drawn (their own props, not the native ones). */
const lines = (id: string) => screen.queryAllByTestId(id);
const texts = (id: string) => lines(id).map((n) => n.props.children as string);
const text = (id: string) => texts(id)[0];
const prop = (id: string, name: string) => lines(id)[0].props[name];
const box = (id: string) => StyleSheet.flatten(lines(id)[0].props.style) as { left: number; top: number; width: number; height: number };

type Node = { props: Record<string, unknown>; children: (Node | string)[] | null };

function walk(visit: (n: Node) => void) {
  const go = (n: Node | Node[] | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(go);
    visit(n);
    n.children?.forEach(go);
  };
  go(screen.toJSON() as unknown as Node);
}

/** Every text line drawn on the card: baseline y and font size. */
function drawnText(): { y: number; fontSize: number; fill: unknown; text: unknown }[] {
  const out: { y: number; fontSize: number; fill: unknown; text: unknown }[] = [];
  walk((n) => {
    if (typeof n.props.y === 'number' && typeof n.props.fontSize === 'number') {
      out.push({ y: n.props.y, fontSize: n.props.fontSize, fill: n.props.fill, text: n.children?.[0] });
    }
  });
  return out;
}

/** Every colour the card draws with: fills, strokes, borders and backgrounds. */
function drawnColours(): string[] {
  const out: string[] = [];
  walk((n) => {
    for (const key of ['fill', 'stroke']) if (typeof n.props[key] === 'string') out.push(n.props[key] as string);
    const style = StyleSheet.flatten(n.props.style as object) as Record<string, unknown> | undefined;
    for (const key of ['borderColor', 'backgroundColor', 'color']) if (typeof style?.[key] === 'string') out.push(style[key] as string);
  });
  return out;
}

const VARIANTS = [
  ['result', 'result-card', () => <ResultCard data={data()} width={360} />],
  ['man of the match', 'motm-card', () => <MotmCard data={data()} width={360} />],
  ['hat-trick', 'hattrick-card', () => <HatTrickCard data={HAT_TRICK} width={360} />],
  ['Team of the Week player', 'totw-player-card', () => <TotwPlayerCard data={TOTW_PLAYER} width={360} />],
  ['Team of the Week team', 'totw-team-card', () => <TotwTeamCard data={TOTW_TEAM} width={360} />],
] as const;

describe.each(VARIANTS)('the %s card', (_name, testID, card) => {
  it('is story-shaped at any width', async () => {
    await render(card());
    expect(StyleSheet.flatten(prop(testID, 'style'))).toMatchObject({ width: 360, height: 640 });
    expect(within(screen.getByTestId(testID)).getByTestId('card-svg').props).toMatchObject({
      width: 360,
      height: 640,
      viewBox: '0 0 360 640',
    });
  });

  it('draws on the dark canvas, whatever the phone mode', async () => {
    await render(card());
    expect(prop('card-background', 'fill')).toBe(C.canvas);
  });

  it('has the Book on Futty QR, encoding exactly https://futty.app, dark on a white square', async () => {
    await render(card());
    expect(screen.getAllByTestId('share-card-qr')).toHaveLength(1);
    const expected = transformMatrixIntoPath(genMatrix('https://futty.app', 'M'), QR_CODE_SIZE);
    expect(screen.getByTestId('share-card-qr-path').props).toMatchObject({
      d: expected.path,
      strokeWidth: expected.cellSize,
      stroke: lightPalette.ink,
    });
    expect(prop('share-card-qr-square', 'fill')).toBe(lightPalette.surface);
    expect(prop('share-card-qr-square', 'width')).toBe(QR_SIZE);
    expect(text('card-book')).toBe('Book on Futty');
    expect(text('card-site')).toBe('futty.app');
  });

  it("keeps everything out of Instagram's top and bottom 250 px", async () => {
    await render(card());
    const qr = screen.getByTestId('share-card-qr').props as { y: number };
    expect(qr.y).toBeGreaterThanOrEqual(SAFE_TOP);
    expect(qr.y + QR_SIZE).toBeLessThanOrEqual(SAFE_BOTTOM);
    const drawn = drawnText();
    expect(drawn.length).toBeGreaterThan(4);
    for (const line of drawn) {
      // The top of the glyphs (about a font size above the baseline) and the baseline.
      expect(line.y - line.fontSize).toBeGreaterThanOrEqual(SAFE_TOP);
      expect(line.y).toBeLessThanOrEqual(SAFE_BOTTOM);
    }
    const logo = box('card-logo');
    expect(logo.top).toBeGreaterThanOrEqual(SAFE_TOP);
  });

  it('never lets its content into the QR band', async () => {
    await render(card());
    const band = new Set(['Book on Futty', 'futty.app']);
    const drawn = drawnText();
    for (const line of drawn.filter((l) => band.has(String(l.text)))) expect(line.y).toBeGreaterThan(BAND_TOP);
    for (const line of drawn.filter((l) => !band.has(String(l.text)))) expect(line.y).toBeLessThanOrEqual(CONTENT_BOTTOM);
  });

  it("shows the venue's @handle when it has one, and nothing otherwise", async () => {
    await render(card());
    expect(lines('card-instagram')).toEqual([]);
    const withHandle = { ...card(), props: { ...card().props, instagram: 'nuevocampo' } };
    await render(withHandle);
    expect(text('card-instagram')).toBe('@nuevocampo');
    expect(prop('card-instagram', 'fill')).toBe(C.muted);
    expect(lines('card-instagram')[0].props.y).toBeLessThanOrEqual(SAFE_BOTTOM);
  });

  it('draws the Futty logo left of the wordmark, in ink, and the when line in muted', async () => {
    await render(card());
    expect(text('card-wordmark')).toBe('Futty');
    expect(prop('card-wordmark', 'fill')).toBe(C.ink);
    expect(prop('card-when', 'fill')).toBe(C.muted);
    expect([prop('card-logo', 'source')].flat()).toEqual([LOGO_MARK]);
    const logo = box('card-logo');
    expect(logo.left + logo.width).toBeLessThanOrEqual(prop('card-wordmark', 'x') as number);
    expect(prop('card-wordmark', 'textAnchor')).toBe('start');
  });

  it('draws only with tokens: the dark palette, kit colours, and the QR square', async () => {
    await render(card());
    const allowed = new Set<string>([
      ...Object.values(C).filter((v): v is string => typeof v === 'string'),
      ...Object.values(kitColours).flatMap((k) => [k.shirt, k.label]),
      lightPalette.surface,
      lightPalette.ink,
    ]);
    const drawn = drawnColours();
    expect(drawn.length).toBeGreaterThan(5);
    expect(drawn.filter((c) => !allowed.has(c))).toEqual([]);
  });
});

describe.each([
  ['result', () => <ResultCard data={data()} width={360} />, 'Full time', 'featureMatches'],
  ['hat-trick', () => <HatTrickCard data={HAT_TRICK} width={360} />, 'Hat-trick', 'featureMatches'],
  ['man of the match', () => <MotmCard data={data()} width={360} />, 'Man of the match', 'featureLeagues'],
  ['Team of the Week player', () => <TotwPlayerCard data={TOTW_PLAYER} width={360} />, 'Team of the Week', 'featureTeamOfWeek'],
  ['Team of the Week team', () => <TotwTeamCard data={TOTW_TEAM} width={360} />, 'Team of the Week', 'featureTeamOfWeek'],
] as const)('the %s card’s pill', (_name, card, label, feature) => {
  it(`is in ${feature}: its colour, Soft and Line`, async () => {
    await render(card());
    expect(text('card-pill-label')).toBe(label);
    expect(prop('card-pill-label', 'fill')).toBe(C[feature]);
    expect(prop('card-pill', 'fill')).toBe(C[`${feature}Soft`]);
    expect(prop('card-pill', 'stroke')).toBe(C[`${feature}Line`]);
  });
});

describe('ResultCard', () => {
  it("shows the server's score, sides, scorers, man of the match, venue and date unchanged", async () => {
    await render(<ResultCard data={data()} width={360} />);
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
    expect(text('card-side-a')).toBe('Limassol Lions');
    expect(text('card-score')).toBe('3 : 1');
    expect(text('card-side-b')).toBe('Nicosia Nomads');
    // Bug hunt 12 Dec (bug 29): one line per scorer, «Name ×2».
    expect(texts('card-scorer-a')).toEqual([`${booker} ×2`, 'Own goal']);
    expect(texts('card-scorer-b')).toEqual([nikos]);
    expect(text('card-motm')).toBe(booker);
  });

  it('draws the score in green on a rounded night panel', async () => {
    await render(<ResultCard data={data()} width={360} />);
    expect(prop('card-panel', 'fill')).toBe(C.night);
    expect(prop('card-panel', 'rx')).toBeGreaterThan(0);
    expect(prop('card-score', 'fill')).toBe(C.green);
    expect(prop('card-side-a', 'fill')).toBe(C.onNight);
  });

  it('draws both team avatars side by side, each with a thin ring in its kit colour, the score between and each name under its avatar', async () => {
    await render(<ResultCard data={data()} width={360} />);
    const a = box('card-avatar-a');
    const b = box('card-avatar-b');
    expect(a.top).toBe(b.top);
    expect(a.left + a.width).toBeLessThan(CARD.width / 2);
    expect(b.left).toBeGreaterThan(CARD.width / 2);
    expect(StyleSheet.flatten(prop('card-avatar-a', 'style'))).toMatchObject({ borderColor: kitColours.kitRed.shirt });
    expect(StyleSheet.flatten(prop('card-avatar-b', 'style'))).toMatchObject({ borderColor: kitColours.kitSky.shirt });
    const ring = (StyleSheet.flatten(prop('card-avatar-a', 'style')) as { borderWidth: number }).borderWidth;
    expect(ring).toBeGreaterThan(0);
    expect(ring).toBeLessThanOrEqual(3);
    // The app's own team avatar, in the team's kit.
    const badges = within(screen.getByTestId('card-avatar-a')).getAllByTestId('team-badge');
    expect(badges).toHaveLength(1);
    expect(StyleSheet.flatten(badges[0].props.style)).toMatchObject({ backgroundColor: kitColours.kitRed.shirt });
    // The score sits between them, at the avatars' height; each name sits under its avatar.
    const score = prop('card-score', 'y') as number;
    expect(score).toBeGreaterThan(a.top);
    expect(score).toBeLessThanOrEqual(a.top + a.height);
    expect(prop('card-score', 'x')).toBe(CARD.width / 2);
    expect(prop('card-side-a', 'y') as number).toBeGreaterThan(a.top + a.height);
    expect(prop('card-side-a', 'x')).toBe(a.left + a.width / 2);
    expect(prop('card-side-b', 'x')).toBe(b.left + b.width / 2);
  });

  it('scales the avatars with the card, so the preview and the full-size copy match', async () => {
    await render(<ResultCard data={data()} width={720} />);
    const big = box('card-avatar-a');
    await render(<ResultCard data={data()} width={360} />);
    const full = box('card-avatar-a');
    expect(big.width).toBe(full.width * 2);
    expect(big.left).toBe(full.left * 2);
  });

  it('a side with no team (a pickup) shows its name only', async () => {
    await render(<ResultCard data={PICKUP()} width={360} />);
    expect(lines('card-avatar-a')).toEqual([]);
    expect(lines('card-avatar-b')).toEqual([]);
    expect(screen.queryAllByTestId('team-badge')).toEqual([]);
    expect(text('card-side-a')).toBe('Bibs');
    expect(text('card-side-b')).toBe('Non-bibs');
  });

  it("a team with no kit colour shows the team avatar's neutral look, with no ring", async () => {
    const old = data({
      sides: [
        { side: 'a', label: 'Old Team', teamId: 't1', score: 1 },
        { side: 'b', label: 'Kit Team', teamId: 't2', score: 0, kitColour: 'kitBlue' },
      ],
    });
    await render(<ResultCard data={old} width={360} />);
    expect(lines('card-avatar-a')).toHaveLength(1);
    expect(StyleSheet.flatten(prop('card-avatar-a', 'style'))).not.toHaveProperty('borderColor');
    expect(StyleSheet.flatten(prop('card-avatar-b', 'style'))).toMatchObject({ borderColor: kitColours.kitBlue.shirt });
  });

  it('puts the man of the match on a surface strip under the panel: a star, the label and the name', async () => {
    await render(<ResultCard data={data()} width={360} />);
    expect(prop('card-motm-strip', 'fill')).toBe(C.surface);
    expect((prop('card-motm-strip', 'y') as number) > (prop('card-panel', 'y') as number) + (prop('card-panel', 'height') as number)).toBe(true);
    expect(prop('card-motm-star', 'fill')).toBe(C.featureLeagues);
    expect(prop('card-motm-star-disc', 'fill')).toBe(C.featureLeaguesSoft);
    expect(text('card-motm-label')).toBe('Man of the match');
    expect(prop('card-motm-label', 'fill')).toBe(C.featureLeagues);
    expect(prop('card-motm', 'fill')).toBe(C.ink);
  });

  it('has no man of the match strip before the vote is decided, and no scorers when none were entered', async () => {
    await render(<ResultCard data={data({ motm: [], goals: [] })} width={360} />);
    expect(lines('card-motm')).toEqual([]);
    expect(lines('card-motm-strip')).toEqual([]);
    expect(lines('card-scorer-a')).toEqual([]);
    expect(screen.queryByText('Man of the match')).toBeNull();
  });

  // Android bug hunt 12 Dec (bug 29): the panel ran to a fixed foot, so a
  // card with a few scorers had a large empty night area. The panel now
  // ends under its last line, and the panel (with the strip) sits in the
  // middle of the room between the pill and the Book on Futty band.
  const rect = (id: string) => {
    const y = prop(id, 'y') as number;
    return { top: y, bottom: y + (prop(id, 'height') as number) };
  };

  it('the panel ends under its last scorer, with the panel and strip centred in the room', async () => {
    await render(<ResultCard data={data()} width={360} />);
    const panel = rect('card-panel');
    const strip = rect('card-motm-strip');
    const last = lines('card-scorer-a').at(-1)!.props.y as number;
    expect(last).toBeLessThan(panel.bottom);
    // No more than a line and a gap below the last scorer.
    expect(panel.bottom - last).toBeLessThanOrEqual(48);
    expect(strip.top).toBeGreaterThan(panel.bottom);
    expect(strip.top - panel.bottom).toBeLessThanOrEqual(24);
    expect(Math.abs(panel.top - CONTENT_TOP - (CONTENT_BOTTOM - strip.bottom))).toBeLessThanOrEqual(1);
    // Everything drawn in the panel stays inside it.
    for (const id of ['card-score', 'card-side-a', 'card-side-b']) {
      const y = prop(id, 'y') as number;
      expect(y).toBeGreaterThan(panel.top);
      expect(y).toBeLessThan(panel.bottom);
    }
  });

  it('with no man of the match the panel alone is centred; a pickup with no scorers is a short panel', async () => {
    const pickup = { sides: [{ side: 'a' as const, label: 'Bibs', teamId: null, score: 2 }, { side: 'b' as const, label: 'Non-bibs', teamId: null, score: 1 }] };
    await render(<ResultCard data={data({ motm: [], goals: [], ...pickup })} width={360} />);
    const panel = rect('card-panel');
    expect(Math.abs(panel.top - CONTENT_TOP - (CONTENT_BOTTOM - panel.bottom))).toBeLessThanOrEqual(1);
    expect(panel.bottom - panel.top).toBeLessThan((CONTENT_BOTTOM - CONTENT_TOP) / 2);
  });

  // Android re-check (12 December): the panel was limited by its width, so a
  // large empty band stayed above and below it. With room, the score has its
  // own line at full size and each name wraps under its own avatar.
  describe('the tall card (room to spare)', () => {
    const longNames = (over: Parameters<typeof data>[0] = {}) =>
      data({
        motm: [],
        sides: [
          { side: 'a', label: 'Limassol Lions Football Club', teamId: 't1', score: 3 },
          { side: 'b', label: 'Nicosia Nomads Athletic Union', teamId: 't2', score: 1 },
        ],
        // One scorer a side, as on the re-check's card.
        goals: [
          { side: 'a', scorer: mockPagePlayer('p-booker'), assist: null },
          { side: 'b', scorer: mockPagePlayer('p-nikos'), assist: null },
        ],
        ...over,
      });

    it.each([
      ['100%', 360],
      ['the full-size copy', 1080],
    ])('at %s: the score one line at full size, each name wrapped between words under its avatar, no empty band', async (_n, width) => {
      await render(<ResultCard data={longNames()} width={width} />);
      const panel = rect('card-panel');
      // The score: one line across the panel, at the full size it is drawn at.
      expect(lines('card-score')).toHaveLength(1);
      expect(prop('card-score', 'fontSize')).toBe(type.display.fontSize * 2);
      expect(prop('card-score', 'x')).toBe(CARD.width / 2);
      // Above the avatars, which sit side by side under it.
      const scale = width / CARD.width;
      const a = box('card-avatar-a');
      expect(prop('card-score', 'y') as number).toBeLessThan(a.top / scale);
      // Each name in whole words, under its own avatar, never cut.
      const nameA = texts('card-side-a');
      const nameB = texts('card-side-b');
      expect(nameA.length).toBeGreaterThan(1);
      expect(nameA.join(' ')).toBe('Limassol Lions Football Club');
      expect(nameB.join(' ')).toBe('Nicosia Nomads Athletic Union');
      for (const line of [...nameA, ...nameB]) expect(line).not.toMatch(/…|\.\.\./);
      for (const l of lines('card-side-a')) expect(l.props.x).toBe((a.left + a.width / 2) / scale);
      // No word alone on a last line.
      expect(nameA.at(-1)!.split(' ').length).toBeGreaterThan(1);
      // No large empty band: the panel fills most of the room, centred.
      const room = CONTENT_BOTTOM - CONTENT_TOP;
      expect(panel.bottom - panel.top).toBeGreaterThan(room * 0.8);
      expect(Math.abs(panel.top - CONTENT_TOP - (CONTENT_BOTTOM - panel.bottom))).toBeLessThanOrEqual(1);
      // Everything stays inside the panel.
      const last = lines('card-scorer-a').at(-1)!.props.y as number;
      expect(last).toBeLessThan(panel.bottom);
      expect(prop('card-score', 'y') as number).toBeGreaterThan(panel.top);
    });

    it('the same card in Greek, at 200% text: the card is an image and doesn’t change with the text size', async () => {
      const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
      await render(
        <TestThemeProvider settings={{ textScale: 2 }} system={{ colorScheme: 'dark' }}>
          <ResultCard data={longNames()} width={360} />
        </TestThemeProvider>,
      );
      expect(prop('card-score', 'fontSize')).toBe(type.display.fontSize * 2);
      expect(texts('card-side-a').join(' ')).toBe('Limassol Lions Football Club');
    });

    it('with a man of the match and no room for the tall card, it is the side-by-side card as before', async () => {
      await render(<ResultCard data={longNames({ motm: [{ ...mockPagePlayer('p-booker'), votes: 4 }] })} width={360} />);
      const a = box('card-avatar-a');
      const score = prop('card-score', 'y') as number;
      expect(score).toBeGreaterThan(a.top);
      expect(score).toBeLessThanOrEqual(a.top + a.height);
    });
  });

  it('wrapName: whole words, balanced, a long word on its own line', () => {
    expect(wrapName('Limassol Lions', 12)).toEqual(['Limassol', 'Lions']);
    expect(wrapName('E2E Android 1 FC', 12)).toEqual(['E2E Android', '1 FC']);
    expect(wrapName('AEK', 12)).toEqual(['AEK']);
    expect(wrapName('Supercalifragilistic FC', 12)).toEqual(['Supercalifragilistic', 'FC']);
  });

  it('the team avatars move with the panel', async () => {
    await render(<ResultCard data={data()} width={360} />);
    const scale = 360 / CARD.width;
    const top = (StyleSheet.flatten(prop('card-avatar-a', 'style')) as { top: number }).top / scale;
    expect(top).toBeGreaterThan(rect('card-panel').top);
  });

  it('keeps many scorers inside the panel, above the man of the match', async () => {
    // Twelve different players (one player's goals are one «×N» line, bug 29).
    const many = Array.from({ length: 12 }, (_, i) => ({
      side: 'a' as const,
      scorer: { playerId: `p${i}`, profileId: null, name: `Player ${i}`, guestName: null },
      assist: null,
    }));
    await render(<ResultCard data={data({ goals: many, sides: [{ side: 'a', label: 'A', teamId: null, score: 12 }, { side: 'b', label: 'B', teamId: null, score: 0 }] })} width={360} />);
    const last = lines('card-scorer-a').at(-1)!.props.y as number;
    expect(last).toBeLessThan((prop('card-panel', 'y') as number) + (prop('card-panel', 'height') as number));
    expect(last).toBeLessThan(prop('card-motm-label', 'y') as number);
  });
});

describe('MotmCard', () => {
  it('shows every tied winner on the night panel, the match on a surface strip, venue and date', async () => {
    await render(
      <MotmCard
        data={data({ motm: [{ ...mockPagePlayer('p-booker'), votes: 3 }, { ...mockPagePlayer('p-nikos'), votes: 3 }] })}
        width={360}
      />,
    );
    expect(texts('card-motm')).toEqual([booker, nikos]);
    expect(prop('card-motm', 'fill')).toBe(C.onNight);
    expect(prop('card-panel', 'fill')).toBe(C.night);
    expect(prop('card-motm-star', 'fill')).toBe(C.featureLeagues);
    expect(text('card-match')).toBe('Limassol Lions 3 : 1 Nicosia Nomads');
    expect(prop('card-strip', 'fill')).toBe(C.surface);
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
  });
});

describe('HatTrickCard', () => {
  it("shows the scorer, the server's goal count, the score, both sides, venue and date", async () => {
    await render(<HatTrickCard data={HAT_TRICK} width={360} />);
    expect(screen.getByText('Hat-trick')).toBeTruthy();
    expect(text('card-player')).toBe('Kostas');
    expect(text('card-goals')).toBe('3 goals');
    expect(prop('card-goals', 'fill')).toBe(C.green);
    expect(text('card-match')).toBe('Limassol Lions 4 : 1 Nicosia Nomads');
    expect(text('card-when')).toBe('Sat 14 Nov · 19:00 · Nuevo Campo');
  });
});

describe('TotwPlayerCard', () => {
  it('shows "I made Team of the Week", the name as the server sent it, format, week and area', async () => {
    await render(<TotwPlayerCard data={TOTW_PLAYER} width={360} />);
    expect(text('card-title')).toBe('I made Team of the Week');
    expect(text('card-player')).toBe('Nikos');
    expect(text('card-format')).toBe('5-a-side');
    expect(text('card-when')).toBe('16–22 Nov · Limassol');
  });

  it('draws green only on the night panel', async () => {
    await render(<TotwPlayerCard data={TOTW_PLAYER} width={360} />);
    expect(prop('card-title', 'fill')).toBe(C.green);
    const others = drawnText().filter((l) => l.text !== 'I made Team of the Week');
    expect(others.every((l) => l.fill !== C.green)).toBe(true);
  });
});

describe('TotwTeamCard', () => {
  it("shows the title, format, week, area and every player's name, two to a line", async () => {
    await render(<TotwTeamCard data={TOTW_TEAM} width={360} />);
    expect(text('card-pill-label')).toBe('Team of the Week');
    expect(text('card-format')).toBe('11-a-side');
    expect(text('card-when')).toBe('16–22 Nov · Limassol');
    expect(texts('card-team-line')).toEqual([
      'Kostas Ioannou',
      'Chris Pappas  ·  Andreas Georgiou',
      'Stelios Michael  ·  Marios Constantinou',
      'Panos Alepis  ·  Dimitris Kyriakou',
      'Anghelo George  ·  Giorgos Christou',
      'Nikos  ·  Savvas Antoniou',
    ]);
    expect(prop('card-team-line', 'fill')).toBe(C.onNight);
  });
});
