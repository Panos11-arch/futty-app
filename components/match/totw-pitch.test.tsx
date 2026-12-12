// S15, restyled like SofaScore's Team of the Round (step "Pitches like
// SofaScore"): a night pitch with thin lines; each player a PlayerDisc (their
// Futty avatar, rating box bottom left, their Futty team's badge bottom right
// where the server names it, the short name underneath); rows spaced for each
// format, 5- to 11-a-side; an empty spot an outlined circle. Strikers at the
// top, the keeper at the bottom. A tap opens the player. A minor shows by
// first name only.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PlayerOfTheWeekCard } from '@/components/match/player-of-the-week-card';
import { noEligiblePlayer, pitchPlayerLabel, TotwPitch } from '@/components/match/totw-pitch';
import { hairline, lightPalette, pitchDisc, space, type as typeScale } from '@/constants/futty-theme';
import type { TeamOfTheWeekPlayer, TeamShape } from '@/lib/match/stats-api';
import { pitchRowGap } from '@/lib/pitch';
import { RATING_BAND_COLOURS, ratingBand } from '@/lib/match/rating';
import { testIdsInOrder } from '../../tests/ads/test-ids';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const SHAPES: Record<string, TeamShape> = {
  '5-a-side': { format: '5-a-side', keepers: 1, defenders: 1, midfielders: 2, strikers: 1 },
  '6-a-side': { format: '6-a-side', keepers: 1, defenders: 2, midfielders: 2, strikers: 1 },
  '7-a-side': { format: '7-a-side', keepers: 1, defenders: 2, midfielders: 3, strikers: 1 },
  '9-a-side': { format: '9-a-side', keepers: 1, defenders: 3, midfielders: 3, strikers: 2 },
  '11-a-side': { format: '11-a-side', keepers: 1, defenders: 4, midfielders: 3, strikers: 3 },
};
const PER_SIDE: Record<string, 5 | 6 | 7 | 9 | 11> = {
  '5-a-side': 5,
  '6-a-side': 6,
  '7-a-side': 7,
  '9-a-side': 9,
  '11-a-side': 11,
};

let n = 0;
const player = (over: Partial<TeamOfTheWeekPlayer>): TeamOfTheWeekPlayer => ({
  profile_id: `p${++n}`,
  name: `Player ${n}`,
  slot: 'mid',
  sort: n,
  games: 1,
  goals: 1,
  assists: 0,
  clean_sheets: 0,
  average_rating: 7.5,
  player_of_the_week: false,
  ...over,
});

/** A full team in the shape, keeper first. */
function full(shape: TeamShape): TeamOfTheWeekPlayer[] {
  const slots = [
    ...Array(shape.keepers).fill('gk'),
    ...Array(shape.defenders).fill('def'),
    ...Array(shape.midfielders).fill('mid'),
    ...Array(shape.strikers).fill('fwd'),
  ] as TeamOfTheWeekPlayer['slot'][];
  return slots.map((slot) => player({ slot }));
}

/** The badge is hidden from screen readers (the player's label says the rating). */
const HIDDEN = { includeHiddenElements: true } as const;
const ratingOf = (id: string) => screen.getByTestId(`totw-pitch-player-${id}-rating`, HIDDEN);
const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

beforeEach(() => {
  mockPush.mockClear();
  n = 0;
});

describe('TotwPitch', () => {
  it.each(Object.entries(SHAPES))('%s: every player in the shape, strikers at the top, keeper at the bottom', async (_, shape) => {
    const players = full(shape);
    await render(<TotwPitch players={players} shape={shape} />);
    for (const p of players) expect(screen.getByTestId(`totw-pitch-player-${p.profile_id}`)).toBeTruthy();
    const rows = screen.getAllByTestId(/^totw-pitch-row-/).map((r) => r.props.testID);
    expect(rows).toEqual(['totw-pitch-row-fwd', 'totw-pitch-row-mid', 'totw-pitch-row-def', 'totw-pitch-row-gk']);
    expect(within(screen.getByTestId('totw-pitch-row-fwd')).getAllByRole('button')).toHaveLength(shape.strikers);
    expect(within(screen.getByTestId('totw-pitch-row-def')).getAllByRole('button')).toHaveLength(shape.defenders);
    expect(within(screen.getByTestId('totw-pitch-row-gk')).getAllByRole('button')).toHaveLength(1);
  });

  it.each(Object.entries(SHAPES))('%s: discs sized and rows spaced for the format', async (format, shape) => {
    const players = full(shape);
    await render(<TotwPitch players={players} shape={shape} />);
    const size = pitchDisc.size[PER_SIDE[format]];
    for (const p of players) expect(flat(`totw-pitch-player-${p.profile_id}-circle`)).toMatchObject({ width: size, height: size });
    expect(flat('totw-pitch-rows').gap).toBe(pitchRowGap(PER_SIDE[format]));
  });

  it('a night pitch with thin lines', async () => {
    await render(<TotwPitch players={full(SHAPES['7-a-side'])} shape={SHAPES['7-a-side']} />);
    expect(flat('totw-pitch').backgroundColor).toBe(lightPalette.night);
    const lines = screen.getAllByTestId(/^pitch-line-/);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const style = StyleSheet.flatten(line.props.style);
      expect(style.borderColor ?? style.backgroundColor).toBe(lightPalette.pitchLine);
      expect(style.borderWidth ?? style.height).toBeLessThanOrEqual(1);
    }
  });

  it('each player: the short name underneath, the rating box; the full name, slot and stats to a screen reader', async () => {
    const players = [
      player({ profile_id: 'st', name: 'Panos Alepis', slot: 'fwd', goals: 4, assists: 1, average_rating: 8.94, player_of_the_week: true }),
      player({ profile_id: 'gk', name: 'Kostas Pierides', slot: 'gk', goals: 0, clean_sheets: 1, average_rating: 7.4 }),
    ];
    await render(<TotwPitch players={players} shape={SHAPES['5-a-side']} />);
    expect(within(screen.getByTestId('totw-pitch-player-st')).getByText('P. Alepis')).toBeTruthy();
    expect(within(screen.getByTestId('totw-pitch-player-gk')).getByText('K. Pierides')).toBeTruthy();
    expect(within(ratingOf('st')).getByText('8.9', HIDDEN)).toBeTruthy();
    expect(within(ratingOf('gk')).getByText('7.4', HIDDEN)).toBeTruthy();
    expect(screen.queryByText('Panos Alepis')).toBeNull();
    expect(screen.queryByText('4 G · 1 A')).toBeNull();
    expect(screen.getByLabelText('Panos Alepis, Striker, rating 8.9, 4 G · 1 A, Player of the week')).toBeTruthy();
    expect(screen.getByLabelText('Kostas Pierides, Goalkeeper, rating 7.4, 1 clean sheet')).toBeTruthy();
  });

  it('the Futty team badge bottom right only where the server names the team', async () => {
    const players = [
      player({ profile_id: 'a', name: 'Panos Alepis', slot: 'fwd', team: { id: 't1', name: 'Kato United' } }),
      player({ profile_id: 'b', name: 'Nikos Ioannou', slot: 'gk' }),
    ];
    await render(<TotwPitch players={players} shape={SHAPES['5-a-side']} />);
    const badge = screen.getByTestId('totw-pitch-player-a-badge');
    expect(within(badge).getByText('KU')).toBeTruthy();
    expect(screen.queryByTestId('totw-pitch-player-b-badge')).toBeNull();
    expect(screen.getByTestId('totw-pitch-player-a').props.accessibilityLabel).toBe('Panos Alepis, Striker, rating 7.5, 1 G, Kato United');
  });

  it('too few eligible players: the rest are outlined circles saying "No eligible player" (decision 1k item 4.4)', async () => {
    await render(<TotwPitch players={[player({ slot: 'fwd' })]} shape={SHAPES['5-a-side']} />);
    expect(screen.getAllByText(noEligiblePlayer())).toHaveLength(4);
    expect(screen.getByTestId('totw-pitch-empty-gk-0')).toBeTruthy();
    expect(screen.getByTestId('totw-pitch-empty-mid-1')).toBeTruthy();
    expect(flat('totw-pitch-empty-gk-0-empty').borderColor).toBe(lightPalette.pitchLine);
    expect(screen.getByLabelText('Goalkeeper: No eligible player')).toBeTruthy();
    expect(noEligiblePlayer().split(' ').length).toBeLessThanOrEqual(3);
  });

  it('a tap opens the player’s profile; a caller can take the tap instead', async () => {
    const p = player({ profile_id: 'abc', slot: 'fwd' });
    await render(<TotwPitch players={[p]} shape={SHAPES['5-a-side']} />);
    await fireEvent.press(screen.getByTestId('totw-pitch-player-abc'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'abc' } });

    const onPress = jest.fn();
    await render(<TotwPitch players={[p]} shape={SHAPES['5-a-side']} onPressPlayer={onPress} />);
    await fireEvent.press(screen.getByTestId('totw-pitch-player-abc'));
    expect(onPress).toHaveBeenCalledWith(p);
  });

  it('pitchPlayerLabel leaves out what isn’t there', () => {
    expect(pitchPlayerLabel(player({ name: 'Nikos', slot: 'def', goals: 0, average_rating: 7 }))).toBe('Nikos, Defence, rating 7.0');
  });
});

describe('PlayerOfTheWeekCard', () => {
  it('name, games, goals and assists, and the rating; no team; a tap opens the profile', async () => {
    const p = player({ profile_id: 'pa', name: 'Panos', games: 2, goals: 4, assists: 1, average_rating: 8.9, player_of_the_week: true });
    await render(<PlayerOfTheWeekCard player={p} />);
    // Capitals from allCaps, not textTransform (Panos, 12 December).
    expect(screen.getByText('PLAYER OF THE WEEK')).toBeTruthy();
    expect(screen.getByText('Panos')).toBeTruthy();
    expect(screen.getByText('2 games · 4 goals, 1 assist')).toBeTruthy();
    expect(screen.getByText('8.9')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('potw-card'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'pa' } });
  });
});

// Spec 05 section 16 (A5): the server names a minor by first name only to
// everyone else (get_public_profiles; supabase/tests/match-s15-rankings).
// The pitch and the card show exactly that name, and nothing else about them.
describe('an under-18 player', () => {
  const minor = player({ profile_id: 'minor', name: 'Eleni', slot: 'fwd', games: 2, goals: 3, average_rating: 8.4, player_of_the_week: true });

  it('on the pitch: first name only, in the text and what a screen reader says', async () => {
    await render(<TotwPitch players={[minor]} shape={SHAPES['5-a-side']} />);
    const spot = screen.getByTestId('totw-pitch-player-minor');
    expect(within(spot).getByText('Eleni')).toBeTruthy();
    expect(spot.props.accessibilityLabel).toBe('Eleni, Striker, rating 8.4, 3 G, Player of the week');
    expect(screen.queryByText(/Constantinou/)).toBeNull();
  });

  it('on the Player of the week card: first name only', async () => {
    await render(<PlayerOfTheWeekCard player={minor} />);
    expect(screen.getByText('Eleni')).toBeTruthy();
    expect(screen.getByTestId('potw-card').props.accessibilityLabel).toBe('Player of the week: Eleni, 2 games · 3 goals, rating 8.4');
    expect(screen.queryByText(/Constantinou/)).toBeNull();
  });
});

// Games and Rankings fixes (Panos, 1 December): a rating anyone can read,
// under the name (image 15), never under the team badge.
describe('the rating badge', () => {
  const one = (average_rating: number) =>
    player({ profile_id: 'a', name: 'Panos Alepis', slot: 'fwd', average_rating, team: { id: 't1', name: 'Kato United' } });

  it.each([9.2, 8.4, 7.2, 6.7, 6.1, 5.4])('%s: the value once, large, on its band over a solid surface', async (rating) => {
    await render(<TotwPitch players={[one(rating)]} shape={SHAPES['5-a-side']} />);
    const shown = screen.getAllByText(rating.toFixed(1), HIDDEN);
    expect(shown).toHaveLength(1);
    expect(StyleSheet.flatten(shown[0].props.style).fontSize).toBe(typeScale.headline.fontSize);
    expect(typeScale.headline.fontSize).toBeGreaterThan(typeScale.caption.fontSize);
    const look = RATING_BAND_COLOURS[ratingBand(rating)];
    expect(StyleSheet.flatten(shown[0].props.style).color).toBe(lightPalette[look.ink]);
    // Solid behind a translucent band (greenSoft), so every band's contrast
    // is rating-badge.test.tsx's: over surface, 4.5:1 in light and dark.
    expect(StyleSheet.flatten(ratingOf('a').props.style).backgroundColor).toBe(lightPalette.surface);
    expect(lightPalette.surface).toMatch(/^#[0-9A-F]{6}$/i);
    const band = within(ratingOf('a')).getByTestId('totw-pitch-player-a-rating-badge', HIDDEN);
    expect(StyleSheet.flatten(band.props.style).backgroundColor).toBe(lightPalette[look.fill]);
  });

  it.each(Object.entries(SHAPES))('%s: below the circle, its team badge and the name; never over them', async (_, shape) => {
    await render(<TotwPitch players={full(shape).map((p) => ({ ...p, team: { id: 't1', name: 'Kato United' } }))} shape={shape} />);
    for (const node of screen.getAllByTestId(/^totw-pitch-player-p\d+-rating$/, HIDDEN)) {
      const id = String(node.props.testID).replace('-rating', '');
      // In the column's flow, after the disc: not absolute, not pulled up.
      const style = StyleSheet.flatten(node.props.style);
      expect(style.position).toBeUndefined();
      expect(style.marginTop ?? 0).toBeGreaterThanOrEqual(0);
      expect(style.marginTop ?? 0).toBe(0);
      const ids = testIdsInOrder();
      expect(ids.indexOf(`${id}-rating`)).toBeGreaterThan(ids.indexOf(`${id}-badge`));
      // And outside the circle that holds the team badge.
      expect(within(screen.getByTestId(`${id}-circle`)).queryByTestId(`${id}-rating`, HIDDEN)).toBeNull();
      expect(within(screen.getByTestId(id)).queryByTestId(`${id}-rating`, HIDDEN)).toBeNull();
    }
  });

  it('fits four across on an iPhone SE, in a competition card too', async () => {
    await render(<TotwPitch players={[one(8.4)]} shape={SHAPES['11-a-side']} />);
    const band = StyleSheet.flatten(screen.getByTestId('totw-pitch-player-a-rating-badge', HIDDEN).props.style);
    const cell = (320 - 2 * space.lg - 2 * space.lg - 2 * hairline - 2 * space.xs) / 4;
    expect(band.minWidth).toBeLessThanOrEqual(cell);
  });

  it('screen readers still hear the rating, once: in the player’s label', async () => {
    await render(<TotwPitch players={[one(8.94)]} shape={SHAPES['5-a-side']} />);
    const spoken = screen.getByRole('button', { name: /Panos Alepis/ });
    expect(spoken.props.accessibilityLabel).toBe('Panos Alepis, Striker, rating 8.9, 1 G, Kato United');
    expect(screen.queryByLabelText('Rating 8.9')).toBeNull();
  });

  it('a tap on the badge opens the player too, once', async () => {
    const onPress = jest.fn();
    const p = one(8.4);
    await render(<TotwPitch players={[p]} shape={SHAPES['5-a-side']} onPressPlayer={onPress} />);
    await fireEvent.press(ratingOf('a'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(p);
    await fireEvent.press(screen.getByTestId('totw-pitch-player-a'));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('an empty spot has no rating', async () => {
    await render(<TotwPitch players={[one(8.4)]} shape={SHAPES['5-a-side']} />);
    expect(screen.getAllByTestId(/-rating$/, HIDDEN)).toHaveLength(1);
  });
});
