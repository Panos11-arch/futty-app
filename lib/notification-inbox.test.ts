// The notifications inbox (SofaScore-style): Cyprus-day groups, short time
// labels, and the round disc each row starts with.
import fs from 'node:fs';
import path from 'node:path';

import {
  discFor,
  discLookupIds,
  fetchDiscLookups,
  groupByType,
  groupInbox,
  groupLabel,
  groupLine,
  groupOpenLine,
  iconFor,
  inboxTimeLabel,
  NOTIFICATION_DISC_KIND,
  NOTIFICATION_ICON,
} from '@/lib/notification-inbox';
import { ICON_NAMES } from '@/components/ui/icon-mapping';
import { NOTIFICATION_TYPES, type AppNotification, type NotificationType } from '@/lib/notifications';

const mockRpc = jest.fn();
const mockIn = jest.fn();
const mockSelect = jest.fn(() => ({ in: mockIn }));
const mockFrom = jest.fn((_table: string) => ({ select: mockSelect }));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => mockFrom(table),
  },
}));

const at = (id: string, created_at: string) => ({ id, created_at });
const titles = (groups: { title: string; data: { id: string }[] }[]) => groups.map((g) => [g.title, g.data.map((n) => n.id)]);

// 12:00 in Cyprus (UTC+2 in winter) on Monday 30 November 2026.
const NOW = new Date('2026-11-30T10:00:00Z');

describe('groupInbox: Cyprus calendar days', () => {
  it('Today starts at Cyprus midnight, not UTC midnight', () => {
    expect(titles(groupInbox([at('a', '2026-11-29T22:00:00Z'), at('b', '2026-11-29T21:59:59Z')], NOW))).toEqual([
      ['Today', ['a']],
      ['Last 7 days', ['b']],
    ]);
  });

  it('Last 7 days is yesterday to 6 days ago; 7 days ago is Last 30 days', () => {
    // 00:00 on Tuesday 24 November in Cyprus is 6 days ago; 23:59:59 on the 23rd is 7.
    expect(titles(groupInbox([at('a', '2026-11-23T22:00:00Z'), at('b', '2026-11-23T21:59:59Z')], NOW))).toEqual([
      ['Last 7 days', ['a']],
      ['Last 30 days', ['b']],
    ]);
  });

  it('Last 30 days runs to 29 days ago; 30 days ago is Earlier (across the October clock change)', () => {
    // 00:00 on 1 November in Cyprus is 29 days ago; 23:59:59 on 31 October is 30.
    expect(titles(groupInbox([at('a', '2026-10-31T22:00:00Z'), at('b', '2026-10-31T21:59:59Z')], NOW))).toEqual([
      ['Last 30 days', ['a']],
      ['Earlier', ['b']],
    ]);
    // Summer time (UTC+3): 21:00 UTC on 24 October is already the 25th in Cyprus.
    expect(titles(groupInbox([at('c', '2026-10-24T21:00:00Z'), at('d', '2026-10-24T20:59:59Z')], new Date('2026-11-23T10:00:00Z')))).toEqual([
      ['Last 30 days', ['c']],
      ['Earlier', ['d']],
    ]);
  });

  it('keeps the server order inside a group, the groups in order, and hides empty ones', () => {
    const groups = groupInbox(
      [at('e1', '2025-01-01T09:00:00Z'), at('t1', '2026-11-30T09:00:00Z'), at('t2', '2026-11-30T08:00:00Z'), at('e2', '2024-06-01T09:00:00Z')],
      NOW
    );
    expect(titles(groups)).toEqual([
      ['Today', ['t1', 't2']],
      ['Earlier', ['e1', 'e2']],
    ]);
    expect(groupInbox([], NOW)).toEqual([]);
  });

  it('a time a little ahead of the phone’s clock is Today', () => {
    expect(titles(groupInbox([at('f', '2026-11-30T10:05:00Z')], NOW))).toEqual([['Today', ['f']]]);
  });
});

describe('inboxTimeLabel', () => {
  it.each([
    ['2026-11-30T10:00:00Z', 'now'],
    ['2026-11-30T09:59:01Z', 'now'],
    ['2026-11-30T10:03:00Z', 'now'], // ahead of the phone's clock
    ['2026-11-30T09:59:00Z', '1m'],
    ['2026-11-30T09:52:00Z', '8m'],
    ['2026-11-30T09:00:01Z', '59m'],
    ['2026-11-30T09:00:00Z', '1h'],
    ['2026-11-30T05:00:00Z', '5h'],
    ['2026-11-29T10:00:01Z', '23h'],
    ['2026-11-29T10:00:00Z', '1d'],
    ['2026-11-27T10:00:00Z', '3d'],
    ['2026-11-23T10:00:01Z', '6d'],
    ['2026-11-23T10:00:00Z', '1w'],
    ['2026-11-16T10:00:00Z', '2w'],
    ['2025-11-30T10:00:00Z', '52w'],
  ])('%s is "%s"', (iso, label) => {
    expect(inboxTimeLabel(iso, NOW)).toBe(label);
  });
});

describe('the round disc', () => {
  it('every notification type has one, so no row is ever blank', () => {
    expect(Object.keys(NOTIFICATION_DISC_KIND).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    for (const type of NOTIFICATION_TYPES) {
      const disc = discFor({ type, data: {} });
      expect(['player', 'team', 'futty']).toContain(disc.kind);
    }
  });

  it('the app lists the same types as the SQL test that checks the server', () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'tests', 'notification-inbox.test.sql'), 'utf8');
    const listed = sql.slice(sql.indexOf('array['), sql.indexOf('];')).match(/'[a-z0-9_]+'/g)?.map((s) => s.slice(1, -1)) ?? [];
    // Spec 13 moving bookings (13 December): the app has booking_move_pay_difference's
    // words and routes before the server has the type.
    // Panos removes this in step 6 when he adds it to notification-inbox.test.sql.
    listed.push('booking_move_pay_difference');
    expect(listed.sort()).toEqual([...NOTIFICATION_TYPES].sort());
  });

  it('the two rows that were blank get the Futty logo', () => {
    expect(discFor({ type: 'motm_vote_open', data: { matchId: 'm1' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'team_of_the_week', data: { weekStart: '2026-11-23' } })).toEqual({ kind: 'futty' });
  });

  it.each<NotificationType>(['friend_request', 'friend_accepted', 'post_liked', 'post_commented', 'post_invite', 'message_new', 'booking_invite'])(
    'from a player (%s): that player’s avatar',
    (type) => {
      expect(NOTIFICATION_DISC_KIND[type]).toBe('player');
      expect(discFor({ type, data: { profileId: 'p1', teamId: 't1' } })).toEqual({ kind: 'player', profileId: 'p1' });
    }
  );

  it.each<NotificationType>([
    'team_invite',
    'team_captain',
    'opposition_invite',
    'opponent_matched',
    'opponent_pay_now',
    'fixture_agreed',
    'fixture_message',
    'followed_team_result',
  ])('about a team (%s): the team’s badge', (type) => {
    expect(NOTIFICATION_DISC_KIND[type]).toBe('team');
    expect(discFor({ type, data: { teamId: 't1', profileId: 'p1' } })).toEqual({ kind: 'team', teamId: 't1' });
  });

  it.each<NotificationType>([
    'booking_cancelled',
    'booking_slot',
    'match_payment_due',
    'match_reminder_24h',
    'motm_vote_open',
    'futty_games',
    'debt_created',
    'account_warned',
    'venue_daily_summary',
  ])('everything else (%s): the Futty logo, even with a player or team in its data', (type) => {
    expect(NOTIFICATION_DISC_KIND[type]).toBe('futty');
    expect(discFor({ type, data: { profileId: 'p1', teamId: 't1' } })).toEqual({ kind: 'futty' });
  });

  it('a player or team notice without the id (the server left it out) shows the Futty logo, never a guess', () => {
    expect(discFor({ type: 'post_liked', data: { post_id: 'x' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'message_new', data: { conversationId: 'c1' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'opponent_matched', data: { offerId: 'o1' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'team_invite', data: { teamId: '' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'friend_request', data: { profileId: 7 } })).toEqual({ kind: 'futty' });
  });

  // The data each sender writes since pay_notification_ids (exact keys, as in
  // supabase/tests/pay-notification-ids-*.test.sql).
  it.each<[NotificationType, Record<string, unknown>]>([
    ['message_new', { conversationId: 'c1', profileId: 'p1' }],
    ['booking_invite', { inviteId: 'i1', bookingId: 'b1', cashOk: true, profileId: 'p1' }],
    ['squad_post', { postId: 's1', postType: 'players', profileId: 'p1' }],
  ])('%s now names the player: their avatar', (type, data) => {
    expect(discFor({ type, data })).toEqual({ kind: 'player', profileId: 'p1' });
  });

  it.each<[NotificationType, Record<string, unknown>]>([
    ['fixture_agreed', { fixtureId: 'f1', teamId: 't1' }],
    ['fixture_message', { fixtureId: 'f1', teamId: 't1' }],
    ['team_member_removed', { teamId: 't1' }],
    ['opponent_matched', { bookingId: 'b1', offerId: 'o1', teamId: 't1' }],
    ['opponent_pay_now', { bookingId: 'b1', offerId: 'o1', shareId: 's1', teamId: 't1' }],
    ['opposition_found', { bookingId: 'b1', offerId: 'o1', teamId: 't1' }],
    ['opposition_invite', { bookingId: 'b1', inviteId: 'i1', teamId: 't1' }],
    ['opposition_left', { bookingId: 'b1', teamId: 't1' }],
    ['opposition_lapsed', { bookingId: 'b1', teamId: 't1' }],
    ['opponent_search_resumed', { bookingId: 'b1', teamId: 't1' }],
    ['no_opponent', { bookingId: 'b1', teamId: 't1' }],
    ['gipedo_opponent_left', { bookingId: 'b1', reason: 'withdrawn', teamId: 't1' }],
    ['gipedo_pulled_out', { bookingId: 'b1', teamId: 't1' }],
  ])('%s now names the team: its badge', (type, data) => {
    expect(discFor({ type, data })).toEqual({ kind: 'team', teamId: 't1' });
  });

  it('a player the recipient may not see is left out by the server: the Futty logo', () => {
    expect(discFor({ type: 'message_new', data: { conversationId: 'c1' } })).toEqual({ kind: 'futty' });
    expect(discFor({ type: 'booking_invite', data: { inviteId: 'i1', bookingId: 'b1', cashOk: false } })).toEqual({
      kind: 'futty',
    });
    expect(discFor({ type: 'squad_post', data: { postId: 's1', postType: 'players' } })).toEqual({ kind: 'futty' });
  });

  it('a type the server adds later shows the Futty logo', () => {
    expect(discFor({ type: 'something_new' as NotificationType, data: { profileId: 'p1' } })).toEqual({ kind: 'futty' });
  });

  it('collects each player and team once, for one lookup each', () => {
    expect(
      discLookupIds([
        { type: 'friend_request', data: { profileId: 'p1' } },
        { type: 'post_liked', data: { profileId: 'p1' } },
        { type: 'friend_accepted', data: { profileId: 'p2' } },
        { type: 'team_captain', data: { teamId: 't1' } },
        { type: 'team_invite', data: { teamId: 't1' } },
        { type: 'futty_games', data: { profileId: 'p3' } },
      ])
    ).toEqual({ profileIds: ['p1', 'p2'], teamIds: ['t1'] });
  });
});

describe('fetchDiscLookups', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks nothing when there is nobody to look up', async () => {
    expect(await fetchDiscLookups([], [])).toEqual({ players: {}, teams: {}, error: null });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('players from the public profile function, teams from teams, in one call each', async () => {
    mockRpc.mockResolvedValue({
      data: [{ id: 'p1', username: 'ann', full_name: 'Ann Lee', avatar_style: 'kit', avatar_kit_colour: 'kitRed', avatar_number: 9 }],
      error: null,
    });
    mockIn.mockResolvedValue({ data: [{ id: 't1', name: 'Kamares FC', kit_colour: 'kitBlue' }], error: null });
    const result = await fetchDiscLookups(['p1'], ['t1']);
    expect(mockRpc).toHaveBeenCalledWith('get_public_profiles', { p_profile_ids: ['p1'] });
    expect(mockFrom).toHaveBeenCalledWith('teams');
    expect(mockSelect).toHaveBeenCalledWith('id, name, kit_colour');
    expect(mockIn).toHaveBeenCalledWith('id', ['t1']);
    expect(result).toEqual({
      players: { p1: { name: 'Ann Lee', kit: { colour: 'kitRed', number: 9 } } },
      teams: { t1: { name: 'Kamares FC', kitColour: 'kitBlue' } },
      error: null,
    });
  });

  it('passes on an error and keeps what did load', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    mockIn.mockResolvedValue({ data: [{ id: 't1', name: 'Kamares FC', kit_colour: null }], error: null });
    expect(await fetchDiscLookups(['p1'], ['t1'])).toEqual({
      players: {},
      teams: { t1: { name: 'Kamares FC', kitColour: null } },
      error: { message: 'offline' },
    });
  });
});

// R3: one card per type inside a day section, when there are 2 or more.
describe('groupByType', () => {
  const note = (id: string, type: NotificationType, over: Partial<AppNotification> = {}): AppNotification => ({
    id,
    type,
    title: `T ${id}`,
    body: `B ${id}`,
    data: {},
    read_at: null,
    created_at: '2026-11-30T09:00:00Z',
    ...over,
  });
  const shape = (entries: ReturnType<typeof groupByType>) =>
    entries.map((e) => (e.kind === 'single' ? e.item.id : [e.type, e.items.map((n) => n.id)]));

  it('nothing in, nothing out', () => expect(groupByType([])).toEqual([]));

  it('a type with one item stays a normal row', () => {
    expect(shape(groupByType([note('a', 'no_opponent'), note('b', 'friend_request')]))).toEqual(['a', 'b']);
  });

  it('mixed types: each group sits where its newest item would, its items newest first', () => {
    const list = [
      note('a', 'friend_request'),
      note('b', 'no_opponent'),
      note('c', 'booking_slot'),
      note('d', 'no_opponent'),
      note('e', 'friend_request'),
      note('f', 'no_opponent'),
    ];
    expect(shape(groupByType(list))).toEqual([
      ['friend_request', ['a', 'e']],
      ['no_opponent', ['b', 'd', 'f']],
      'c',
    ]);
  });

  it('orders by time even if the list is not', () => {
    const old = note('old', 'no_opponent', { created_at: '2026-11-30T07:00:00Z' });
    const mid = note('mid', 'booking_slot', { created_at: '2026-11-30T08:00:00Z' });
    const fresh = note('new', 'no_opponent', { created_at: '2026-11-30T09:00:00Z' });
    const list = [old, mid, fresh];
    expect(shape(groupByType(list))).toEqual([['no_opponent', ['new', 'old']], 'mid']);
    expect(list).toEqual([old, mid, fresh]);
  });

  it('unread when any item is; read only when all are', () => {
    const read = { read_at: '2026-11-30T09:30:00Z' };
    const [some] = groupByType([note('a', 'no_opponent', read), note('b', 'no_opponent')]);
    const [none] = groupByType([note('a', 'no_opponent', read), note('b', 'no_opponent', read)]);
    expect(some).toMatchObject({ kind: 'group', unreadIds: ['b'] });
    expect(none).toMatchObject({ kind: 'group', unreadIds: [] });
  });

  it('counts different bookings once; an item without one adds none', () => {
    const [g] = groupByType([
      note('a', 'no_opponent', { data: { bookingId: 'b1' } }),
      note('b', 'no_opponent', { data: { bookingId: 'b2' } }),
      note('c', 'no_opponent', { data: { bookingId: 'b1' } }),
      note('d', 'no_opponent', { data: { bookingId: 7 } }),
      note('e', 'no_opponent', { data: null as unknown as Record<string, unknown> }),
    ]);
    expect(g).toMatchObject({ games: 2 });
  });

  it('never groups across day sections', () => {
    const list = [
      note('a', 'no_opponent'),
      note('b', 'no_opponent', { created_at: '2026-11-28T09:00:00Z' }),
      note('c', 'no_opponent', { created_at: '2026-11-27T09:00:00Z' }),
    ];
    expect(groupInbox(list, NOW).map((s) => [s.title, shape(groupByType(s.data))])).toEqual([
      ['Today', ['a']],
      ['Last 7 days', [['no_opponent', ['b', 'c']]]],
    ]);
  });

  it.each([
    [2, 3, '2 games · 3 updates', '3 updates about 2 games'],
    [1, 2, '1 game · 2 updates', '2 updates about 1 game'],
    [0, 3, '3 updates', '3 updates'],
  ])('%s games, %s updates', (games, count, line, open) => {
    expect(groupLine({ games, count })).toBe(line);
    expect(groupOpenLine({ games, count })).toBe(open);
  });

  it('reads out the type, the count and whether it is unread', () => {
    const read = { read_at: '2026-11-30T09:30:00Z' };
    const label = (...l: AppNotification[]) => {
      const [g] = groupByType(l);
      return g.kind === 'group' ? groupLabel(g) : '';
    };
    expect(label(note('a', 'friend_request'), note('b', 'friend_request', read))).toBe(
      'Friend requests, 2 updates, unread. T a. B a'
    );
    expect(label(note('a', 'friend_request', read), note('b', 'friend_request', read))).toBe(
      'Friend requests, 2 updates, read. T a. B a'
    );
  });
});

describe('the type icon', () => {
  it('every type has one, from the app’s icons', () => {
    expect(Object.keys(NOTIFICATION_ICON).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    for (const { icon } of Object.values(NOTIFICATION_ICON)) expect(ICON_NAMES).toContain(icon);
  });

  it.each<[NotificationType, string, string]>([
    ['no_opponent', 'magnifyingglass', 'warning'],
    ['top_up_charged', 'creditcard.fill', 'danger'],
    ['booking_move_pay_difference', 'creditcard.fill', 'warning'],
    ['match_after_game', 'star', 'info'],
    ['game_feedback', 'star.fill', 'info'],
    ['motm_vote_open', 'trophy', 'warning'],
    ['booking_cancelled', 'xmark', 'neutral'],
    ['booking_slot', 'calendar', 'positive'],
  ])('%s is %s, %s (07)', (type, icon, tone) => expect(iconFor(type)).toEqual({ icon, tone }));

  it('a type the server adds later shows the bell', () => {
    expect(iconFor('something_new' as NotificationType)).toEqual({ icon: 'bell', tone: 'neutral' });
  });
});
