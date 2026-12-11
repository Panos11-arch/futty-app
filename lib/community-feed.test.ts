import { i18n } from '@/lib/i18n';

import type { MatchResultItem, SquadPostItem } from './community';
import {
  feedKey,
  mergePages,
  nextCursor,
  ownPostHref,
  postChips,
  postSubtitle,
  resultSubtitle,
  scoreLabel,
  scoreText,
  keepLastWords,
  winnerSide,
  spotsLabel,
  timeAgo,
} from './community-feed';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// 25 November 2026, 12:00 in Cyprus (UTC+2 in winter).
const NOW = new Date('2026-11-25T10:00:00Z');

function post(over: Partial<SquadPostItem> = {}): SquadPostItem {
  return {
    kind: 'squad_post',
    item_id: 'p1',
    sort_at: '2026-11-25T06:00:00Z',
    actor_kind: 'player',
    actor_id: 'u1',
    actor_name: 'Anna',
    scheduled_at: '2026-11-26T18:00:00Z', // tomorrow 20:00 Cyprus
    format: '5-a-side',
    venue_name: 'Nuevo Campo',
    venue_city: 'Nicosia',
    post_type: 'players',
    post_status: 'open',
    spots: 2,
    level_min: 5,
    level_max: 7,
    v2: false,
    mine: false,
    can_message: false,
    booking_id: null,
    ...over,
  };
}

function result(over: Partial<MatchResultItem> = {}): MatchResultItem {
  return {
    kind: 'match_result',
    item_id: 'm1',
    sort_at: '2026-11-25T08:00:00Z',
    actor_kind: 'team',
    actor_id: 't1',
    actor_name: 'Kato United',
    scheduled_at: '2026-11-24T18:00:00Z',
    format: '5-a-side',
    venue_name: null,
    league: true,
    side_a_label: 'Kato United',
    side_a_team_id: 't1',
    side_b_label: 'Limassol Lions',
    side_b_team_id: 't2',
    side_a_score: 3,
    side_b_score: 2,
    forfeit_side: null,
    ...over,
  };
}

describe('timeAgo', () => {
  it.each([
    ['2026-11-25T09:59:30Z', 'now'],
    ['2026-11-25T09:55:00Z', '5 min'],
    ['2026-11-25T08:00:00Z', '2 h'],
    ['2026-11-24T09:00:00Z', '1 d'],
    ['2026-11-04T10:00:00Z', '3 w'],
  ])('%s is %s ago', (iso, expected) => {
    expect(timeAgo(iso, NOW)).toBe(expected);
  });

  it('a time in the future reads as now', () => {
    expect(timeAgo('2026-11-25T11:00:00Z', NOW)).toBe('now');
  });
});

describe('spotsLabel', () => {
  it('one, many, none', () => {
    expect(spotsLabel(1)).toBe('1 spot');
    expect(spotsLabel(3)).toBe('3 spots');
    expect(spotsLabel(0)).toBe('0 spots');
    expect(spotsLabel(null)).toBeNull();
  });
});

describe('subtitles', () => {
  it('posts say what they want and when they were posted', () => {
    expect(postSubtitle(post(), NOW)).toBe('Looking for players · 4 h');
    expect(postSubtitle(post({ post_type: 'opposition' }), NOW)).toBe('Looking for opposition · 4 h');
  });

  it('results', () => {
    expect(resultSubtitle(result(), NOW)).toBe('Match result · 2 h');
  });
});

describe('postChips (community polish: facts as chips, not a sentence)', () => {
  it('a players post: spots, level, place and day, in that order', () => {
    expect(postChips(post(), NOW)).toEqual([
      { key: 'spots', label: '2 spots', icon: 'person.2.fill' },
      { key: 'level', label: 'Level 5.0–7.0', icon: 'star' },
      { key: 'place', label: 'Nuevo Campo', icon: 'mappin.and.ellipse' },
      { key: 'city', label: 'Nicosia', icon: 'building.2.fill' },
      { key: 'when', label: 'Tomorrow 20:00', icon: 'calendar' },
      { key: 'format', label: '5-a-side', icon: 'sportscourt.fill' },
    ]);
  });

  it('one spot, one level', () => {
    const chips = postChips(post({ spots: 1, level_min: 8, level_max: 8 }), NOW);
    expect(chips.map((c) => c.label).slice(0, 2)).toEqual(['1 spot', 'Level 8.0']);
  });

  it('today and a later day', () => {
    expect(postChips(post({ scheduled_at: '2026-11-25T16:30:00Z' }), NOW).find((c) => c.key === 'when')?.label).toBe(
      'Today 18:30',
    );
    expect(postChips(post({ scheduled_at: '2026-11-27T17:00:00Z' }), NOW).find((c) => c.key === 'when')?.label).toBe(
      'Friday 27 Nov 19:00',
    );
  });

  it('leaves out what the server does not give', () => {
    const chips = postChips(post({ spots: null, level_min: null, venue_city: null, format: null }), NOW);
    expect(chips).toEqual([
      { key: 'place', label: 'Nuevo Campo', icon: 'mappin.and.ellipse' },
      { key: 'when', label: 'Tomorrow 20:00', icon: 'calendar' },
    ]);
    expect(postChips(post({ venue_name: null, venue_city: 'Nicosia' }), NOW).filter((c) => c.key === 'place' || c.key === 'city')).toEqual([
      { key: 'city', label: 'Nicosia', icon: 'building.2.fill' },
    ]);
    expect(postChips(post({ venue_name: null, venue_city: null }), NOW).some((c) => c.key === 'place' || c.key === 'city')).toBe(false);
  });

  it('an opposition post has no spots chip', () => {
    expect(postChips(post({ post_type: 'opposition', spots: null }), NOW).map((c) => c.key)).toEqual([
      'level',
      'place',
      'city',
      'when',
      'format',
    ]);
  });

  it('labels stay short: no sentence, no full stop', () => {
    for (const chip of postChips(post(), NOW)) {
      expect(chip.label).not.toMatch(/\.$| · /);
      expect(chip.label.split(' ').length).toBeLessThanOrEqual(6);
    }
  });
});

describe('score', () => {
  it('a played match', () => {
    expect(scoreText(result())).toBe('3 : 2');
    expect(scoreLabel(result())).toBe('Kato United 3, Limassol Lions 2');
  });

  it('a forfeit names the winner', () => {
    const forfeit = result({ forfeit_side: 'a', side_a_score: null, side_b_score: null });
    expect(scoreText(forfeit)).toBe('Forfeit');
    expect(scoreLabel(forfeit)).toBe('Limassol Lions won by forfeit');
    expect(scoreLabel(result({ forfeit_side: 'b' }))).toBe('Kato United won by forfeit');
  });

  it('a side nobody logged shows "–", never 0 (decided by Panos, 4 December)', () => {
    expect(scoreText(result({ side_a_score: null, side_b_score: null }))).toBe('– : –');
    expect(scoreText(result({ side_b_score: null }))).toBe('3 : –');
    expect(scoreText(result({ side_a_score: null }))).toBe('– : 2');
  });

  it('VoiceOver reads the names only when a side has no score', () => {
    expect(scoreLabel(result({ side_a_score: null, side_b_score: null }))).toBe('Kato United, Limassol Lions');
    expect(scoreLabel(result({ side_b_score: null }))).toBe('Kato United, Limassol Lions');
  });
});

describe('paging', () => {
  it('keys by kind and id, so a post and a match never clash', () => {
    expect(feedKey(post({ item_id: 'x' }))).not.toBe(feedKey(result({ item_id: 'x' })));
  });

  it('the cursor is the last row', () => {
    expect(nextCursor([post(), result()])).toEqual({ at: result().sort_at, id: 'm1' });
    expect(nextCursor([])).toBeNull();
  });

  it('merging drops repeats and keeps order', () => {
    const a = post({ item_id: 'a' });
    const b = result({ item_id: 'b' });
    const c = post({ item_id: 'c' });
    expect(mergePages([a, b], [b, c]).map((i) => i.item_id)).toEqual(['a', 'b', 'c']);
  });
});

describe('ownPostHref (bug 27 Nov: Open post opens my game)', () => {
  it.each([
    ['players', 'open', false],
    ['players', 'open', true],
    ['opposition', 'open', true],
    ['opposition', 'matched', false],
    ['players', 'full', true],
  ] as const)('a %s post (%s, v2 %s) with a booking opens that booking', (post_type, post_status, v2) => {
    expect(ownPostHref(post({ mine: true, post_type, post_status, v2, booking_id: 'b1' }))).toEqual({
      pathname: '/booking/[id]',
      params: { id: 'b1' },
    });
  });

  it('a matched opposition post with no booking opens its fixture', () => {
    expect(ownPostHref(post({ mine: true, post_type: 'opposition', post_status: 'matched', booking_id: null }))).toEqual({
      pathname: '/fixture-confirmed',
      params: { kind: 'squad', id: 'p1' },
    });
  });

  it.each([
    ['players', 'open'],
    ['players', 'matched'],
    ['opposition', 'open'],
    ['opposition', 'cancelled'],
  ] as const)('a %s post (%s) with no booking has nothing to open', (post_type, post_status) => {
    expect(ownPostHref(post({ mine: true, post_type, post_status, booking_id: null }))).toBeNull();
  });
});

describe('winnerSide (the bold name on a result card)', () => {
  it.each([
    [3, 2, null, 'a'],
    [0, 1, null, 'b'],
    [1, 1, null, null],
    [null, null, null, null],
    [2, null, null, null],
    [null, null, 'a', 'b'],
    [null, null, 'b', 'a'],
    [5, 0, 'a', 'b'],
  ] as const)('%s : %s, forfeit %s → %s', (a, b, forfeit, winner) => {
    expect(winnerSide({ side_a_score: a, side_b_score: b, forfeit_side: forfeit })).toBe(winner);
  });
});

describe('keepLastWords ("1 FC" stays together on a result card)', () => {
  it('a non-breaking space between the last two words, only there', () => {
    expect(keepLastWords('E2E Android 1 FC')).toBe('E2E Android 1\u00a0FC');
    expect(keepLastWords('Kato FC')).toBe('Kato\u00a0FC');
  });
  it('one word, stray spaces, nothing', () => {
    expect(keepLastWords('Bibs')).toBe('Bibs');
    expect(keepLastWords('  Kato   FC ')).toBe('Kato\u00a0FC');
    expect(keepLastWords('')).toBe('');
  });
  it('two long words stay breakable: glued, they would split inside a word', () => {
    expect(keepLastWords('Limassol Lions')).toBe('Limassol Lions');
  });
});

// WORDS-D (phone test, 11 December): the format chip in the app's language.
describe('postChips in Greek', () => {
  beforeEach(() => i18n.changeLanguage('el'));
  afterEach(() => i18n.changeLanguage('en'));

  it('the format chip says «5x5», with the level and tomorrow in Greek', () => {
    const labels = postChips(post({ level_min: 8, level_max: 8 }), NOW).map((c) => c.label);
    expect(labels).toContain('5x5');
    expect(labels).toContain('Επίπεδο 8,0');
    expect(labels).toContain('Αύριο 20:00');
    expect(labels.join(' ')).not.toMatch(/a-side|Level|Tomorrow/);
  });
});
