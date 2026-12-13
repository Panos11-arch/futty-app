import { i18n } from '@/lib/i18n';
import {
  alwaysSentForViewer,
  clearQuietHours,
  getMyQuietHours,
  groupSwitchableTypes,
  isVenueNotificationType,
  NOTIFICATION_GROUPS,
  NOTIFICATION_TYPES,
  notificationLabel,
  quietHoursCrossMidnight,
  quietHoursError,
  sectionsForViewer,
  setNotificationEnabled,
  setQuietHours,
  withDefaults,
} from '@/lib/notifications';

let mockCalls: unknown[][] = [];
let mockResponse: { data: unknown; error: unknown } = { data: null, error: null };

jest.mock('@/lib/supabase', () => {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'upsert', 'delete', 'maybeSingle']) {
    query[method] = (...args: unknown[]) => {
      mockCalls.push([method, ...args]);
      return query;
    };
  }
  query.then = (resolve: (r: unknown) => unknown) => resolve(mockResponse);
  return {
    supabase: {
      from: (table: string) => {
        mockCalls.push(['from', table]);
        return query;
      },
    },
  };
});

beforeEach(() => {
  mockCalls = [];
  mockResponse = { data: null, error: null };
});

describe('setNotificationEnabled', () => {
  it('turning a type off writes the player’s own row with enabled false', async () => {
    await setNotificationEnabled('me', 'match_reminder_2h', false);
    expect(mockCalls).toEqual([
      ['from', 'notification_settings'],
      ['upsert', { profile_id: 'me', type: 'match_reminder_2h', enabled: false }, { onConflict: 'profile_id,type' }],
    ]);
  });
});

describe('quiet hours', () => {
  it('saves a span past midnight as given', async () => {
    await setQuietHours('me', { starts: '23:00', ends: '07:00' });
    expect(mockCalls).toEqual([
      ['from', 'notification_quiet_hours'],
      ['upsert', { profile_id: 'me', starts_local: '23:00', ends_local: '07:00' }, { onConflict: 'profile_id' }],
    ]);
  });

  it('reads the row back as HH:MM', async () => {
    mockResponse = { data: { starts_local: '23:00:00', ends_local: '07:00:00' }, error: null };
    expect((await getMyQuietHours()).quietHours).toEqual({ starts: '23:00', ends: '07:00' });
  });

  it('no row means off', async () => {
    expect((await getMyQuietHours()).quietHours).toBeNull();
  });

  it('turning them off deletes the row', async () => {
    await clearQuietHours('me');
    expect(mockCalls).toEqual([['from', 'notification_quiet_hours'], ['delete'], ['eq', 'profile_id', 'me']]);
  });

  it('needs both times, and they can’t be the same', () => {
    expect(quietHoursError({ starts: '23:00' })).toBe('Pick a start and an end time.');
    expect(quietHoursError({ starts: '22:00', ends: '22:00' })).toBe('Start and end can’t be the same time.');
    expect(quietHoursError({ starts: '23:00', ends: '07:00' })).toBeNull();
  });

  it('knows a span past midnight', () => {
    expect(quietHoursCrossMidnight({ starts: '23:00', ends: '07:00' })).toBe(true);
    expect(quietHoursCrossMidnight({ starts: '13:00', ends: '15:00' })).toBe(false);
  });
});

describe('groupSwitchableTypes', () => {
  it('groups the switchable types, leaves always-sent ones out, and puts unknown ones under Other', () => {
    const sections = groupSwitchableTypes([
      { type: 'squad_post', always_sent: false },
      { type: 'match_reminder_2h', always_sent: false },
      { type: 'followed_team_result', always_sent: false },
      { type: 'debt_created', always_sent: true },
      { type: 'brand_new_thing', always_sent: false },
    ]);
    expect(sections).toEqual([
      { key: 'games', types: ['match_reminder_2h'] },
      { key: 'follows', types: ['followed_team_result'] },
      { key: 'community', types: ['squad_post'] },
      { key: 'other', types: ['brand_new_thing'] },
    ]);
  });

  it('names an unknown type in words', () => {
    expect(notificationLabel('brand_new_thing')).toBe('Brand new thing');
    expect(notificationLabel('match_reminder_2h')).toBe('2 hours before a game');
  });
});

describe('venue notification types', () => {
  const venueRows = [
    { type: 'venue_new_booking', always_sent: false },
    { type: 'venue_booking_cancelled', always_sent: false },
    { type: 'venue_short_game', always_sent: false },
    { type: 'venue_daily_summary', always_sent: false },
  ];

  it('go under Venue, not Other', () => {
    const sections = groupSwitchableTypes([{ type: 'squad_post', always_sent: false }, ...venueRows]);
    expect(sections).toEqual([
      { key: 'community', types: ['squad_post'] },
      {
        key: 'venue',
       
        types: ['venue_new_booking', 'venue_booking_cancelled', 'venue_short_game', 'venue_daily_summary'],
      },
    ]);
  });

  it.each([
    ['venue_new_booking', 'A new booking at your venue'],
    ['venue_booking_cancelled', 'A booking at your venue is cancelled'],
    ['venue_short_game', 'A game at your venue is short of players'],
    ['venue_daily_summary', 'Tomorrow’s summary, at 20:00'],
  ])('%s has a plain-word label', (type, label) => {
    expect(notificationLabel(type)).toBe(label);
  });

  it('only venue staff see the Venue group', () => {
    const sections = groupSwitchableTypes([{ type: 'squad_post', always_sent: false }, ...venueRows]);
    expect(sectionsForViewer(sections, false).map((s) => s.key)).toEqual(['community']);
    expect(sectionsForViewer(sections, true).map((s) => s.key)).toEqual(['community', 'venue']);
  });

  it('a venue type the server makes always-sent is still hidden from non-staff', () => {
    expect(alwaysSentForViewer(['debt_created', 'venue_daily_summary'], false)).toEqual(['debt_created']);
    expect(alwaysSentForViewer(['debt_created', 'venue_daily_summary'], true)).toEqual([
      'debt_created',
      'venue_daily_summary',
    ]);
  });
});

// P6e: venue-offered players (supabase/migrations/20261117153008_pay_venue_player.sql).
// The staff's three go under Venue, for staff only; the booker's two under
// Your games.
describe('venue player notification types', () => {
  const rows = [
    'venue_player_offered',
    'venue_player_withdrawn',
    'venue_player_accepted',
    'venue_player_declined',
    'venue_player_removed',
    // N2: the team asks the venue for a player; the venue adds one.
    'venue_player_requested',
    'venue_player_added',
  ].map((type) => ({ type, always_sent: false }));

  it('staff types under Venue, the team’s under Your games, none under Other', () => {
    expect(groupSwitchableTypes(rows)).toEqual([
      {
        key: 'games',
       
        types: ['venue_player_offered', 'venue_player_withdrawn', 'venue_player_added'],
      },
      {
        key: 'venue',
       
        types: ['venue_player_accepted', 'venue_player_declined', 'venue_player_removed', 'venue_player_requested'],
      },
    ]);
  });

  it('a booker who isn’t venue staff sees only theirs', () => {
    expect(sectionsForViewer(groupSwitchableTypes(rows), false).map((s) => s.key)).toEqual(['games']);
  });

  it.each([
    ['venue_player_offered', 'A venue offers your game a player'],
    ['venue_player_withdrawn', 'A venue withdraws its player'],
    ['venue_player_accepted', 'A booker accepts your player'],
    ['venue_player_declined', 'A booker declines your player'],
    ['venue_player_removed', 'A booker removes your player'],
    ['venue_player_requested', 'A team asks your venue for a player'],
    ['venue_player_added', 'A venue adds a player to your game'],
  ])('%s has a plain-word label', (type, label) => {
    expect(notificationLabel(type)).toBe(label);
  });
});

// A7a: team of the week (supabase/migrations/20261118010100_match_team_of_the_week.sql).
describe('team of the week notification type', () => {
  it('goes under Your games, after man of the match voting, with its words', () => {
    const sections = groupSwitchableTypes([
      { type: 'motm_vote_open', always_sent: false },
      { type: 'team_of_the_week', always_sent: false },
    ]);
    expect(sections).toEqual([{ key: 'games', types: ['motm_vote_open', 'team_of_the_week'] }]);
    expect(notificationLabel('team_of_the_week')).toBe('You’re in the team of the week');
  });
});

describe('saved search notification type', () => {
  it('goes under Community, after team invites, with its words (decision 1d.1)', () => {
    const sections = groupSwitchableTypes([
      { type: 'squad_post', always_sent: false },
      { type: 'saved_search_match', always_sent: false },
      { type: 'team_invite', always_sent: false },
    ]);
    expect(sections).toEqual([
      { key: 'community', types: ['squad_post', 'team_invite', 'saved_search_match'] },
    ]);
    expect(notificationLabel('saved_search_match')).toBe('Your saved searches');
  });
});

// A11: streak badges (supabase/migrations/20261118184516_match_streaks.sql).
describe('streak badge notification type', () => {
  it('goes under Your games, after team of the week, with its words', () => {
    const sections = groupSwitchableTypes([
      { type: 'team_of_the_week', always_sent: false },
      { type: 'streak_badge', always_sent: false },
    ]);
    expect(sections).toEqual([{ key: 'games', types: ['team_of_the_week', 'streak_badge'] }]);
    expect(notificationLabel('streak_badge')).toBe('Streak badges');
  });
});

// S14: "Premium and offers" (match-record.md decision 1k item 7), off by
// default (Apple guideline 4.5.4).
describe('Premium and offers notification type', () => {
  it('has its own Premium group and words', () => {
    const sections = groupSwitchableTypes([
      { type: 'team_of_the_week', always_sent: false },
      { type: 'premium_offers', always_sent: false, default_enabled: false },
    ]);
    expect(sections).toEqual([
      { key: 'games', types: ['team_of_the_week'] },
      { key: 'premium', types: ['premium_offers'] },
    ]);
    expect(notificationLabel('premium_offers')).toBe('Premium and offers');
  });

  it('withDefaults: a type that is off by default and has no row is off; a row wins', () => {
    const types = [
      { type: 'team_of_the_week', always_sent: false },
      { type: 'premium_offers', always_sent: false, default_enabled: false },
    ];
    expect(withDefaults(types, {})).toEqual({ premium_offers: false });
    expect(withDefaults(types, { premium_offers: true, team_of_the_week: false })).toEqual({
      premium_offers: true,
      team_of_the_week: false,
    });
    expect(withDefaults([], { squad_post: false })).toEqual({ squad_post: false });
  });
});

// Doc 28 prompt 1 (block clashes): staff moved a game to another pitch. Always
// sent, so it shows in the always-sent list with a label, not as its type.
describe('booking_pitch_moved', () => {
  it('has a plain-word label', () => {
    expect(notificationLabel('booking_pitch_moved')).toBe('Your game moves pitch');
  });
});

// S20: the two friend pushes are switchable, under Community, by name.
describe('friend notifications', () => {
  it('sit in Community with their labels', () => {
    const groups = groupSwitchableTypes([
      { type: 'friend_request', always_sent: false },
      { type: 'friend_accepted', always_sent: false },
    ] as Parameters<typeof groupSwitchableTypes>[0]);
    const community = groups.find((g) => g.key === 'community');
    expect(community?.types).toEqual(['friend_request', 'friend_accepted']);
    expect(notificationLabel('friend_request')).toBe('Friend requests');
    expect(notificationLabel('friend_accepted')).toBe('Accepted friend requests');
  });
});

// S20A: becoming captain and being removed from a team are switchable, under Community.
describe('team notifications', () => {
  it('sit in Community with their labels', () => {
    const groups = groupSwitchableTypes([
      { type: 'team_invite', always_sent: false },
      { type: 'team_captain', always_sent: false },
      { type: 'team_member_removed', always_sent: false },
    ] as Parameters<typeof groupSwitchableTypes>[0]);
    const community = groups.find((g) => g.key === 'community');
    expect(community?.types).toEqual(['team_invite', 'team_captain', 'team_member_removed']);
    expect(notificationLabel('team_captain')).toBe('You become captain');
    expect(notificationLabel('team_member_removed')).toBe('Removed from a team');
  });
});

// S20A (b): an invited card player's spot lapsed (always sent).
it('names the lapsed-spot notification', () => {
  expect(notificationLabel('booking_spot_lapsed')).toBe('Your game spot lapses');
});

// G5: Futty Games reminders and "beat your score", one switch, off by
// default (Apple guideline 4.5.4).
describe('Futty Games notification type', () => {
  it('has its own Futty Games group, before Premium, with its words', () => {
    const sections = groupSwitchableTypes([
      { type: 'premium_offers', always_sent: false, default_enabled: false },
      { type: 'futty_games', always_sent: false, default_enabled: false },
      { type: 'squad_post', always_sent: false },
    ]);
    expect(sections).toEqual([
      { key: 'community', types: ['squad_post'] },
      { key: 'futty_games', types: ['futty_games'] },
      { key: 'premium', types: ['premium_offers'] },
    ]);
    expect(notificationLabel('futty_games')).toBe('Futty Games reminders');
  });

  it('is off until the player switches it on', () => {
    const types = [{ type: 'futty_games', always_sent: false, default_enabled: false }];
    expect(withDefaults(types, {})).toEqual({ futty_games: false });
    expect(withDefaults(types, { futty_games: true })).toEqual({ futty_games: true });
  });

  it('is shown to players who are not venue staff', () => {
    const sections = groupSwitchableTypes([{ type: 'futty_games', always_sent: false, default_enabled: false }]);
    expect(sectionsForViewer(sections, false).map((s) => s.key)).toEqual(['futty_games']);
  });
});

describe('S7b post notification types', () => {
  const rows = [
    { type: 'post_liked', always_sent: false },
    { type: 'post_commented', always_sent: false },
    { type: 'post_invite', always_sent: false },
    { type: 'content_removed', always_sent: true },
    { type: 'content_hidden', always_sent: true },
    { type: 'account_warned', always_sent: true },
    { type: 'account_restricted', always_sent: true },
  ];

  it('likes and comments have a switch, under Community', () => {
    const community = groupSwitchableTypes(rows).find((s) => s.key === 'community');
    expect(community?.types).toEqual(['post_liked', 'post_commented', 'post_invite']);
    expect(notificationLabel('post_liked')).toBe('Likes on your posts');
    expect(notificationLabel('post_commented')).toBe('Comments on your posts');
    // Panos, 1 December: invites to a friend's post, with their own switch.
    expect(notificationLabel('post_invite')).toBe('Invites to posts');
  });

  it('removal, hidden-for-review, warnings and restrictions have no switch', () => {
    const switchable = groupSwitchableTypes(rows).flatMap((s) => s.types);
    for (const t of ['content_removed', 'content_hidden', 'account_warned', 'account_restricted']) {
      expect(switchable).not.toContain(t);
      expect(notificationLabel(t)).not.toBe(t);
    }
  });
});

describe('S20C opponent notification types', () => {
  // As #281 seeds them: opponent_pay_now is always sent.
  const rows = [
    { type: 'opponent_matched', always_sent: false },
    { type: 'opponent_pay_now', always_sent: true },
    { type: 'opponent_none_left', always_sent: false },
    { type: 'opponent_search_resumed', always_sent: false },
    // Follow-up 2: side A stopped looking while an offer was out.
    { type: 'opponent_search_stopped', always_sent: false },
  ];

  it.each([
    ['opponent_matched', 'You’re matched with a team'],
    ['opponent_pay_now', 'Pay to play a matched game'],
    ['opponent_none_left', 'No opponent at your level yet'],
    ['opponent_search_resumed', 'Your opponent search restarts'],
    ['opponent_search_stopped', 'Your opponent search was stopped'],
  ])('%s has a plain-word label', (type, label) => {
    expect(notificationLabel(type)).toBe(label);
  });

  it('the four switchable ones sit under Your games', () => {
    const games = groupSwitchableTypes(rows).find((s) => s.key === 'games');
    expect(games?.types).toEqual(['opponent_matched', 'opponent_none_left', 'opponent_search_resumed', 'opponent_search_stopped']);
  });

  it('opponent_pay_now has no switch anywhere, but is listed as always sent', () => {
    const switchable = groupSwitchableTypes(rows).flatMap((s) => s.types);
    expect(switchable).not.toContain('opponent_pay_now');
    expect(NOTIFICATION_GROUPS.flatMap((g) => g.types)).not.toContain('opponent_pay_now');
    expect(alwaysSentForViewer(['opponent_pay_now'], false)).toEqual(['opponent_pay_now']);
  });
});

// S20B: "Next game on the lock screen" (supabase/migrations/20261129230000_match_s20b_live_activity.sql),
// on by default; asked for by Anghelo.
describe('next game on the lock screen', () => {
  it('goes under Your games, after the 2-hour reminder, with its words', () => {
    const sections = groupSwitchableTypes([
      { type: 'match_reminder_2h', always_sent: false },
      { type: 'next_game_lock_screen', always_sent: false, default_enabled: true },
      { type: 'match_after_game', always_sent: false },
    ]);
    expect(sections).toEqual([
      { key: 'games', types: ['match_reminder_2h', 'next_game_lock_screen', 'match_after_game'] },
    ]);
    expect(notificationLabel('next_game_lock_screen')).toBe('Next game on the lock screen');
  });
});

// N3 (spec 05 section 17): "How was the game at <venue>?" for a game with nothing to log.
describe('How was the game?', () => {
  it('goes under Your games, after the after-game push, with its words', () => {
    const sections = groupSwitchableTypes([
      { type: 'match_after_game', always_sent: false },
      { type: 'game_feedback', always_sent: false },
    ]);
    expect(sections).toEqual([{ key: 'games', types: ['match_after_game', 'game_feedback'] }]);
    expect(notificationLabel('game_feedback')).toBe('How was the game?');
  });
});

// C1 (spec 13, "Refunds and disputes on bought credit"): the player's four
// money notices and the staff's two, all always sent (Panos, 7 December), so
// none has a switch; the staff's are hidden from everyone else and open the
// venue dashboard.
describe('bought credit refunded or disputed (C1)', () => {
  const player = ['credit_refunded', 'credit_on_hold', 'credit_released', 'credit_dispute_lost'];
  const staff = ['venue_credit_refunded', 'venue_credit_dispute_lost'];

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('are known types; always sent, so in no group', () => {
    for (const type of [...player, ...staff]) expect(NOTIFICATION_TYPES).toContain(type);
    const rows = [...player, ...staff].map((type) => ({ type, always_sent: true }));
    expect(groupSwitchableTypes(rows)).toEqual([]);
  });

  it('the staff’s two are venue types: hidden from players, shown to staff', () => {
    for (const type of staff) expect(isVenueNotificationType(type)).toBe(true);
    for (const type of player) expect(isVenueNotificationType(type)).toBe(false);
    expect(alwaysSentForViewer([...player, ...staff], false)).toEqual(player);
    expect(alwaysSentForViewer([...player, ...staff], true)).toEqual([...player, ...staff]);
  });

  it.each([
    ['credit_refunded', 'Credit refunded to your card', 'Επιστροφή πίστωσης στην κάρτα σου'],
    ['credit_on_hold', 'Credit on hold', 'Πίστωση σε αναμονή'],
    ['credit_released', 'Credit you can use again', 'Πίστωση ξανά διαθέσιμη'],
    ['credit_dispute_lost', 'Credit removed after a dispute', 'Αφαίρεση πίστωσης μετά από αμφισβήτηση'],
    ['venue_credit_refunded', 'A credit purchase is refunded', 'Επιστροφή αγοράς πίστωσης'],
    ['venue_credit_dispute_lost', 'A credit purchase lost in a dispute', 'Αγορά πίστωσης χαμένη σε αμφισβήτηση'],
  ])('%s: its words in English and Greek', async (type, en, el) => {
    expect(notificationLabel(type)).toBe(en);
    await i18n.changeLanguage('el');
    expect(notificationLabel(type)).toBe(el);
  });
});

// P3a (spec 13, "In-app orders from the venue's menu"): staff hear of a paid
// order (a venue type, with a switch); the player hears of a refunded order
// (money, always sent: Panos, 9 December).
describe('menu orders (P3a)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('are known types; the paid order is a venue type, the refund the player\u2019s', () => {
    expect(NOTIFICATION_TYPES).toContain('venue_order_paid');
    expect(NOTIFICATION_TYPES).toContain('venue_order_refunded');
    expect(isVenueNotificationType('venue_order_paid')).toBe(true);
    expect(isVenueNotificationType('venue_order_refunded')).toBe(false);
    expect(alwaysSentForViewer(['venue_order_refunded'], false)).toEqual(['venue_order_refunded']);
  });

  it.each([
    ['venue_order_paid', 'A new order from the menu', 'Νέα παραγγελία από το μενού'],
    ['venue_order_refunded', 'An order refunded to your card', 'Επιστροφή παραγγελίας στην κάρτα σου'],
  ])('%s: its words in English and Greek', async (type, en, el) => {
    expect(notificationLabel(type)).toBe(en);
    await i18n.changeLanguage('el');
    expect(notificationLabel(type)).toBe(el);
  });
});

// P1d (spec 13, "Venue cancellation policy"): a filled late-cancelled spot
// and a venue's goodwill refund, the player's, always sent (money).
describe('late refunds (P1d)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('are known player types, always sent', () => {
    for (const type of ['booking_late_refund_filled', 'booking_goodwill_refund']) {
      expect(NOTIFICATION_TYPES).toContain(type);
      expect(isVenueNotificationType(type)).toBe(false);
      expect(alwaysSentForViewer([type], false)).toEqual([type]);
    }
  });

  it.each([
    ['booking_late_refund_filled', 'Money back when your late-cancelled spot is filled',
      'Επιστροφή όταν καλυφθεί η θέση που ακύρωσες αργά'],
    ['booking_goodwill_refund', 'A venue refunds your spot', 'Επιστροφή χρημάτων από το γήπεδο'],
  ])('%s: its words in English and Greek', async (type, en, el) => {
    expect(notificationLabel(type)).toBe(en);
    await i18n.changeLanguage('el');
    expect(notificationLabel(type)).toBe(el);
  });
});

// N4c-1a: premium_ended and competition_not_premium push now, with a switch
// each (Panos, 8 December; categories my call), on until switched off.
describe('premium_ended and competition_not_premium switches', () => {
  const types = [
    { type: 'match_score_rejected', always_sent: false },
    { type: 'competition_not_premium', always_sent: false, default_enabled: true },
    { type: 'premium_offers', always_sent: false, default_enabled: false },
    { type: 'premium_ended', always_sent: false, default_enabled: true },
  ];

  it('premium_ended is in Premium after offers; competition_not_premium is in Your games', () => {
    expect(groupSwitchableTypes(types)).toEqual([
      { key: 'games', types: ['match_score_rejected', 'competition_not_premium'] },
      { key: 'premium', types: ['premium_offers', 'premium_ended'] },
    ]);
  });

  it('both are on with no saved row; offers stay off; a saved row wins', () => {
    expect(withDefaults(types, {})).toEqual({ premium_offers: false });
    expect(withDefaults(types, { premium_ended: false })).toEqual({ premium_offers: false, premium_ended: false });
  });
});

// Spec 13 "Moving bookings" (13 December): the booker pays a format change's
// difference (Panos's step 6). Always sent, the player's; the label is the title.
// (booking_moved, its label and disc came with PR 521.)
describe('moving bookings', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('the difference is a known player type, always sent, so in no group', () => {
    for (const type of ['booking_move_pay_difference']) {
      expect(NOTIFICATION_TYPES).toContain(type);
      expect(isVenueNotificationType(type)).toBe(false);
      expect(alwaysSentForViewer([type], false)).toEqual([type]);
      expect(groupSwitchableTypes([{ type, always_sent: true }])).toEqual([]);
    }
  });

  it.each([
    ['booking_move_pay_difference', 'Pay the difference', 'Πλήρωσε τη διαφορά'],
  ])('%s: its words in English and Greek', async (type, en, el) => {
    expect(notificationLabel(type)).toBe(en);
    await i18n.changeLanguage('el');
    expect(notificationLabel(type)).toBe(el);
  });
});
