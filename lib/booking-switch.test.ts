// P12: the switch control's words. Every amount is booking_detail's; the
// refusals are switch_refusal's codes in plain words.
import { switchInfo } from '@/lib/booking-detail.fixtures';
import {
  allMarked,
  cyprusDayTimeLabel,
  halfOtherLine,
  halfTeamLine,
  halfWaitingMessage,
  isHalfSwitch,
  isSevenSwitch,
  moneyRowFor,
  sevenFreedLine,
  sevenMoneyLine,
  sevenNotice,
  sevenPlayerLine,
  type SevenSwitchInfo,
  type SevenSwitchPlayer,
  type SevenSwitchRow,
  switchButtonLabel,
  switchClosesLabel,
  switchErrorMessage,
  switchMoneyWords,
  switchPlayersPerSide,
  switchTarget,
} from '@/lib/booking-switch';
import { CHANGED_RULES, primeRules, SPEC_RULES } from '@/lib/rules.fixtures';
import { setCachedRules } from '@/lib/rules';
import { i18n } from '@/lib/i18n';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

afterEach(() => {
  setCachedRules(null);
  mockRpc.mockReset();
});

describe('switchTarget', () => {
  it('the side the server offers, for the booker who can switch', () => {
    expect(switchTarget(switchInfo({ to_players_per_side: 6 }), true)).toBe(6);
    expect(switchTarget(switchInfo(), true)).toBe(5);
  });

  it('nothing for anyone else, or when the server says no', () => {
    expect(switchTarget(switchInfo(), false)).toBeNull();
    expect(switchTarget(switchInfo({ can_switch: false, refusal: 'switch_closed' }), true)).toBeNull();
    expect(switchTarget(switchInfo({ switched: true, can_switch: false, to_players_per_side: null }), true)).toBeNull();
    expect(switchTarget(null, true)).toBeNull();
    expect(switchTarget(undefined, true)).toBeNull();
  });
});

describe('labels', () => {
  it('the button and when switching closes, in Cyprus time', () => {
    expect(switchButtonLabel(6)).toBe('Switch to 6 v 6');
    expect(switchButtonLabel(5)).toBe('Switch to 5 v 5');
    expect(cyprusDayTimeLabel('2026-11-16T10:00:00+00:00')).toBe('Mon 16 Nov at 12:00');
    expect(switchClosesLabel(switchInfo())).toBe('You can switch once, until Mon 16 Nov at 12:00.');
    expect(switchClosesLabel(switchInfo({ closes_at: undefined }))).toBe('You can switch once.');
  });
});

describe('switchMoneyWords: the server amounts, in words', () => {
  it('P1a, a booking under the 7 December policy: back, never credit', () => {
    const info = switchInfo({ to_players_per_side: 6, money: 'refund', each_cents: 100, booker_cents: 100 });
    expect(switchMoneyWords(info, 'Nuevo Campo', true)).toEqual([
      'The booking becomes 6 v 6.',
      "Each player who has paid gets €1.00 back: to their card, to the credit they paid with, or in cash from the venue. A payment that's still held gets it when it's taken.",
      "A player paying cash who hasn't paid yet pays €1.00 less at the venue instead.",
      'Every player is told.',
    ]);
  });

  it('5 v 5 -> 6 v 6: credit', () => {
    const info = switchInfo({ to_players_per_side: 6, money: 'credit', each_cents: 100, booker_cents: 100 });
    expect(switchMoneyWords(info, 'Nuevo Campo', true)).toEqual([
      'The booking becomes 6 v 6.',
      "Each player who has paid gets €1.00 back as credit at Nuevo Campo. A payment that's still held gets it when it's taken.",
      "A player paying cash who hasn't paid yet pays €1.00 less at the venue instead.",
      'Every player is told.',
    ]);
  });

  it("the booker's own amount, when the leftover cents make it differ (€55: 92 each, 88 for the booker)", () => {
    const info = switchInfo({ to_players_per_side: 6, money: 'credit', each_cents: 92, booker_cents: 88 });
    expect(switchMoneyWords(info, 'Nuevo Campo', true)).toContain('You get €0.88.');
    expect(switchMoneyWords(info, 'Nuevo Campo', false)).not.toContain('You get €0.88.');
  });

  it('6 v 6 -> 5 v 5: more after the match, ticked cash included', () => {
    expect(switchMoneyWords(switchInfo(), 'Nuevo Campo', true)).toEqual([
      'The booking becomes 5 v 5.',
      'Each player who has paid, in the app or in cash at the venue, pays €1.00 more after the match, charged to their card with the top-ups.',
      "A player paying cash who hasn't paid yet pays €1.00 more at the venue instead.",
      'Every player is told.',
    ]);
    const odd = switchInfo({ each_cents: 92, booker_cents: 96 });
    expect(switchMoneyWords(odd, 'Nuevo Campo', true)).toContain('You pay €0.96 more.');
  });

  it('pay-all: no money changes', () => {
    expect(switchMoneyWords(switchInfo({ money: 'none', each_cents: undefined, booker_cents: undefined }), 'Nuevo Campo', true)).toEqual([
      'The booking becomes 5 v 5.',
      'You paid for everyone, so no money changes.',
      'Every player is told.',
    ]);
  });
});

describe('switchErrorMessage: every refusal in plain words', () => {
  it.each([
    ['not_booker', 'Only the booker can switch this booking.'],
    ['already_switched', 'This booking has already been switched. A booking can only be switched once.'],
    ['already_that_format', 'The booking is already that format.'],
    ['too_many_players', "More than 10 players have joined, so it can't go back to 5 v 5."],
    ['six_a_side_not_allowed', "This venue doesn't allow 6 v 6 on this pitch."],
    ['not_switchable', "This booking can't be switched."],
    ['invalid_players_per_side', "This booking can't be switched."],
    ['booking_cancelled', 'This booking has been cancelled.'],
    ['booking_not_confirmed', 'Finish paying for the booking first, then you can switch it.'],
    ['booking_not_found', 'This booking could not be found.'],
    ['not_authenticated', 'Sign in again to book.'],
    ['something_unexpected', "The booking couldn't be switched. Try again."],
  ])('%s', (code, words) => expect(switchErrorMessage(code)).toBe(words));

  it('switch_closed follows app_rules, and has no number before they load', () => {
    expect(switchErrorMessage('switch_closed')).toBe("Kickoff is too close, so this booking can't be switched now.");
    primeRules(SPEC_RULES);
    expect(switchErrorMessage('switch_closed')).toBe("Switching closes 6 hours before kickoff, so this booking can't be switched now.");
    primeRules(CHANGED_RULES);
    expect(switchErrorMessage('switch_closed')).toBe("Switching closes 4 hours before kickoff, so this booking can't be switched now.");
  });
});

describe('switchPlayersPerSide', () => {
  it('sends only the booking id and the side', async () => {
    mockRpc.mockResolvedValue({ data: { result: 'switched' }, error: null });
    await expect(switchPlayersPerSide('b1', 6)).resolves.toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('switch_players_per_side', { p_booking_id: 'b1', p_players_per_side: 6 });
  });

  it("the server's refusal, in words", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'too_many_players' } });
    await expect(switchPlayersPerSide('b1', 5)).resolves.toBe("More than 10 players have joined, so it can't go back to 5 v 5.");
  });
});

// P2 (spec 13 "7 v 7 -> 5 v 5", Panos 8 December): what booking_switch_info
// sends for spec 13's worked example: 7-a-side €100.00 on Pitch 1 + 2,
// 5-a-side €60.00, 14 players at €7.14 (the booker €7.18) + €0.45.
// supabase/tests/pay-switching-6-seven-to-five.test.sql checks the server
// sends exactly these rows.
const ROWS: SevenSwitchRow[] = [
  { benched: 0, players: 10, money: 'refund', each_cents: 114, booker_money: 'refund', booker_cents: 118 },
  { benched: 1, players: 11, money: 'refund', each_cents: 169, booker_money: 'refund', booker_cents: 168 },
  { benched: 2, players: 12, money: 'refund', each_cents: 214, booker_money: 'refund', booker_cents: 218 },
  { benched: 3, players: 13, money: 'refund', each_cents: 253, booker_money: 'refund', booker_cents: 250 },
  { benched: 4, players: 14, money: 'refund', each_cents: 286, booker_money: 'refund', booker_cents: 282 },
];

function player(n: number, overrides: Partial<SevenSwitchPlayer> = {}): SevenSwitchPlayer {
  return { share_id: `s${n}`, name: `Player ${n}`, refund_cents: 759, held_cents: 0, cash_back_cents: 0, ...overrides };
}

function sevenInfo(overrides: Partial<SevenSwitchInfo> = {}): SevenSwitchInfo {
  return {
    ...switchInfo({ money: 'refund', each_cents: 114, booker_cents: 118 }),
    from_players_per_side: 7,
    to_players_per_side: 5,
    pay_all: false,
    extras_needed: 4,
    extra_players: [player(13), player(12), player(11), player(10)],
    money_by_benched: ROWS,
    new_price_cents: 6000,
    kept_pitch: 'Pitch 1',
    freed_pitch: 'Pitch 2',
    ...overrides,
  };
}

describe('P2: 7 v 7 -> 5 v 5', () => {
  it('is told apart from a 5 v 5 / 6 v 6 switch', () => {
    expect(isSevenSwitch(sevenInfo())).toBe(true);
    expect(isSevenSwitch(switchInfo())).toBe(false);
    expect(isSevenSwitch(null)).toBe(false);
  });

  it("looks up the server's row for the number benched, once every player above 10 is marked", () => {
    const info = sevenInfo();
    expect(moneyRowFor(info, { s10: 'remove', s11: 'remove', s12: 'remove' })).toBeNull();
    expect(allMarked(info, { s10: 'remove', s11: 'remove', s12: 'remove' })).toBe(false);
    expect(moneyRowFor(info, { s10: 'remove', s11: 'remove', s12: 'remove', s13: 'remove' })).toBe(ROWS[0]);
    expect(moneyRowFor(info, { s10: 'bench', s11: 'bench', s12: 'remove', s13: 'remove' })).toBe(ROWS[2]);
    expect(moneyRowFor(info, { s10: 'bench', s11: 'remove', s12: 'remove', s13: 'remove' })).toBe(ROWS[1]);
  });

  it('the money line: spec 13 worked examples, the exact amounts', () => {
    const info = sevenInfo();
    expect(sevenMoneyLine(info, {}, true)).toBe('Mark the players to see the money.');
    // 4 removed: 10 at €6.00, €1.14 back each, the booker €1.18.
    expect(sevenMoneyLine(info, { s10: 'remove', s11: 'remove', s12: 'remove', s13: 'remove' }, true)).toBe(
      '10 players share €60.00: each gets €1.14 back. You get €1.18 back.',
    );
    // 2 benched + 2 removed: 12 at €5.00, €2.14 back each, the booker €2.18.
    expect(sevenMoneyLine(info, { s10: 'bench', s11: 'bench', s12: 'remove', s13: 'remove' }, true)).toBe(
      '12 players share €60.00: each gets €2.14 back. You get €2.18 back.',
    );
    // 1 benched + 3 removed: 11 at €5.45 (the booker €5.50): €1.69 back, the booker €1.68.
    expect(sevenMoneyLine(info, { s10: 'bench', s11: 'remove', s12: 'remove', s13: 'remove' }, true)).toBe(
      '11 players share €60.00: each gets €1.69 back. You get €1.68 back.',
    );
    expect(sevenMoneyLine(info, { s10: 'remove', s11: 'remove', s12: 'remove', s13: 'remove' }, false)).toBe(
      '10 players share €60.00: each gets €1.14 back.',
    );
  });

  it('the money line: more after the match, no change, and pay-all', () => {
    const extra = sevenInfo({
      extras_needed: 0,
      extra_players: [],
      money_by_benched: [{ benched: 0, players: 10, money: 'extra', each_cents: 30, booker_money: 'extra', booker_cents: 30 }],
    });
    expect(sevenMoneyLine(extra, {}, true)).toBe('10 players share €60.00: each pays €0.30 more afterwards.');
    const none = sevenInfo({
      extras_needed: 0,
      money_by_benched: [{ benched: 0, players: 10, money: 'none', each_cents: 0, booker_money: 'none', booker_cents: 0 }],
    });
    expect(sevenMoneyLine(none, {}, true)).toBe('10 players share €60.00: no money changes.');
    const payAll = sevenInfo({
      pay_all: true,
      money_by_benched: [{ benched: 0, players: 10, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 4000 }],
    });
    expect(sevenMoneyLine(payAll, { s10: 'remove', s11: 'remove', s12: 'remove', s13: 'remove' }, true)).toBe(
      'Now €60.00: €40.00 back to your card.',
    );
  });

  it("the line under each player, from the server's amounts", () => {
    const info = sevenInfo();
    expect(sevenPlayerLine(info, player(10), undefined)).toBe('Plays.');
    expect(sevenPlayerLine(info, player(10), 'bench')).toBe('Bench: stays and pays an equal share.');
    expect(sevenPlayerLine(info, player(10), 'remove')).toBe('Removed: gets €7.59 back.');
    // A Premium player paid no fee on his own spot: €7.14.
    expect(sevenPlayerLine(info, player(10, { refund_cents: 714 }), 'remove')).toBe('Removed: gets €7.14 back.');
    expect(sevenPlayerLine(info, player(10, { refund_cents: 45, cash_back_cents: 714 }), 'remove')).toBe(
      'Removed: the venue hands back €7.14, plus €0.45 back.',
    );
    expect(sevenPlayerLine(info, player(10, { refund_cents: 0, cash_back_cents: 714 }), 'remove')).toBe(
      'Removed: the venue hands back €7.14 in cash.',
    );
    expect(sevenPlayerLine(info, player(10, { refund_cents: 0, held_cents: 759 }), 'remove')).toBe(
      'Removed: their held payment is let go.',
    );
    expect(sevenPlayerLine(info, player(10, { refund_cents: 0 }), 'remove')).toBe(
      "Removed: hasn't paid, so nothing goes back.",
    );
    expect(sevenPlayerLine(sevenInfo({ pay_all: true }), player(10, { refund_cents: 0 }), 'remove')).toBe(
      'Removed: you paid for everyone, so the spot goes.',
    );
  });

  it('the notice, how many to mark, and the pitch freed', () => {
    expect(sevenNotice(sevenInfo())).toEqual([
      'You can switch once.',
      'Benched players stay and pay an equal share.',
      'Removed players leave the game and get their money back.',
      'Mark 4 players Bench or Remove.',
    ]);
    expect(sevenNotice(sevenInfo({ extras_needed: 1 }))[3]).toBe('Mark 1 player Bench or Remove.');
    expect(sevenNotice(sevenInfo({ extras_needed: 0 }))).toHaveLength(3);
    expect(sevenFreedLine(sevenInfo())).toBe('Pitch 2 will be free for others.');
    expect(sevenFreedLine(sevenInfo({ freed_pitch: null }))).toBeNull();
  });

  it('the new refusals in words', () => {
    expect(switchErrorMessage('choices_needed')).toBe('Mark every player above 10 Bench or Remove first.');
    expect(switchErrorMessage('invalid_choices')).toBe('The players have changed. Close this and try again.');
  });

  it('sends the marks with the booking id and the side, nothing else', async () => {
    mockRpc.mockResolvedValue({ data: {}, error: null });
    await expect(switchPlayersPerSide('b1', 5, { s10: 'bench', s11: 'remove' })).resolves.toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('switch_players_per_side', {
      p_booking_id: 'b1',
      p_players_per_side: 5,
      p_choices: { s10: 'bench', s11: 'remove' },
    });
  });

  it('in Greek too', async () => {
    await i18n.changeLanguage('el');
    try {
      expect(sevenFreedLine(sevenInfo())).toBe('Το Pitch 2 θα είναι ελεύθερο για άλλους.');
      expect(switchButtonLabel(5)).toBe('Αλλαγή σε 5x5');
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

// P2b (Panos, 8 December): a half-pitch 7 v 7 (two teams, each paying half)
// switching to 5 v 5, with spec 13's P2b worked-example amounts as
// booking_switch_info sends them to side A's captain: 7-a-side €70.00 on
// Pitch 1 + 2, 5-a-side €60.00 (€30.00 a team); team A 7 at €5.00, team B 5
// at €5.00.
function halfInfo(overrides: Partial<SevenSwitchInfo> = {}): SevenSwitchInfo {
  return {
    ...switchInfo({ money: 'extra', each_cents: 100, booker_cents: 100 }),
    half: true,
    team: 'a',
    from_players_per_side: 7,
    to_players_per_side: 5,
    pay_all: false,
    extras_needed: 2,
    extra_players: [5, 6].map((n) => ({
      share_id: `a${n}`,
      name: `A player ${n}`,
      refund_cents: n === 6 ? 500 : 545,
      held_cents: 0,
      cash_back_cents: 0,
    })),
    money_by_benched: [
      { benched: 0, players: 5, money: 'extra', each_cents: 100, booker_money: 'extra', booker_cents: 100 },
      { benched: 1, players: 6, money: 'none', each_cents: 0, booker_money: 'none', booker_cents: 0 },
      { benched: 2, players: 7, money: 'refund', each_cents: 72, booker_money: 'refund', booker_cents: 68 },
    ],
    other_money: { players: 5, money: 'extra', each_cents: 100, booker_money: 'extra', booker_cents: 100, pay_all: false },
    new_price_cents: 6000,
    team_price_cents: 3000,
    kept_pitch: 'Pitch 1',
    freed_pitch: 'Pitch 2',
    ...overrides,
  };
}

describe('P2b: a half-pitch 7 v 7 -> 5 v 5', () => {
  it('either captain the server lets switch, booker or not', () => {
    expect(isHalfSwitch(halfInfo())).toBe(true);
    expect(isHalfSwitch(switchInfo())).toBe(false);
    expect(switchTarget(halfInfo(), true)).toBe(5);
    expect(switchTarget(halfInfo({ team: 'b' }), false)).toBe(5);
    expect(switchTarget(halfInfo({ can_switch: false, refusal: 'other_captain_switches' }), false)).toBeNull();
    expect(switchTarget(halfInfo({ switched: true, can_switch: false }), true)).toBeNull();
  });

  it('the captain who waits for the other captain is told why; nobody else is', () => {
    expect(halfWaitingMessage(halfInfo({ can_switch: false, refusal: 'other_captain_switches', extras_needed: 0 }))).toBe(
      'Other team has over 5 players, so their captain switches.',
    );
    expect(halfWaitingMessage(halfInfo({ can_switch: false, refusal: 'both_teams_over_five', extras_needed: 0 }))).toBe(
      "Both teams have over 5 players, so nobody can switch.",
    );
    expect(halfWaitingMessage(halfInfo())).toBeNull();
    expect(halfWaitingMessage(halfInfo({ can_switch: false, refusal: 'switch_closed' }))).toBeNull();
    expect(halfWaitingMessage(halfInfo({ switched: true, can_switch: false, refusal: 'already_switched' }))).toBeNull();
    expect(halfWaitingMessage(sevenInfo({ can_switch: false, refusal: 'other_captain_switches' }))).toBeNull();
    expect(halfWaitingMessage(null)).toBeNull();
  });

  it("his team's money line, from the server's row for the number benched", () => {
    expect(halfTeamLine(halfInfo(), {})).toBe('Mark the players to see the money.');
    expect(halfTeamLine(halfInfo(), { a5: 'remove', a6: 'remove' })).toBe(
      'Your team: 5 share €30.00; each tops up €1.00 later.',
    );
    expect(halfTeamLine(halfInfo(), { a5: 'bench', a6: 'remove' })).toBe(
      'Your team: 6 share €30.00, no money changes.',
    );
    expect(halfTeamLine(halfInfo(), { a5: 'bench', a6: 'bench' })).toBe(
      'Your team: 7 share €30.00, €0.72 back each. You get €0.68 back.',
    );
  });

  it("the other team's line, and both teams with 5", () => {
    expect(halfOtherLine(halfInfo())).toBe(
      'Other team: 5 share €30.00; each tops up €1.00 later.',
    );
    const both = halfInfo({ extras_needed: 0, extra_players: [], money_by_benched: [
      { benched: 0, players: 5, money: 'extra', each_cents: 100, booker_money: 'extra', booker_cents: 100 },
    ] });
    expect(halfTeamLine(both, {})).toBe('Your team: 5 share €30.00; each tops up €1.00 later.');
  });

  it('a captain who paid for everyone, on either team', () => {
    const own = halfInfo({
      pay_all: true,
      money_by_benched: [
        { benched: 0, players: 5, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 500 },
        { benched: 1, players: 6, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 500 },
        { benched: 2, players: 7, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 500 },
      ],
    });
    expect(halfTeamLine(own, { a5: 'remove', a6: 'remove' })).toBe('Your team: now €30.00, €5.00 back to your card.');
    expect(sevenPlayerLine(own, own.extra_players[0], 'remove')).toBe('Removed: you paid for everyone, so the spot goes.');
    const other = halfInfo({
      other_money: { players: 5, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 500, pay_all: true },
    });
    expect(halfOtherLine(other)).toBe("Other team: now €30.00, €5.00 back to their captain's card.");
  });

  it("an odd 5-a-side price: the other team's captain carries the cents", () => {
    const odd = halfInfo({
      team_price_cents: 2277,
      other_money: { players: 5, money: 'refund', each_cents: 45, booker_money: 'refund', booker_cents: 43, pay_all: false },
    });
    expect(halfOtherLine(odd)).toBe(
      'Other team: 5 share €22.77, €0.45 back each. Their captain gets €0.43 back.',
    );
  });

  // Panos, 10 December: the captain's own amount is its own sentence, chosen
  // by booker_money (which can go the other way from money).
  it("the captain's own sentence follows booker_money, not money", () => {
    const opposite = halfInfo({
      money_by_benched: [
        { benched: 2, players: 7, money: 'refund', each_cents: 72, booker_money: 'extra', booker_cents: 30 },
      ],
      other_money: { players: 5, money: 'refund', each_cents: 45, booker_money: 'extra', booker_cents: 20, pay_all: false },
    });
    expect(halfTeamLine(opposite, { a5: 'bench', a6: 'bench' })).toBe(
      'Your team: 7 share €30.00, €0.72 back each. You pay €0.30 more after the match.',
    );
    expect(halfOtherLine(opposite)).toBe(
      'Other team: 5 share €30.00, €0.45 back each. Their captain pays €0.20 more after the match.',
    );
    const seven = sevenInfo({
      extras_needed: 0,
      money_by_benched: [{ benched: 0, players: 10, money: 'refund', each_cents: 114, booker_money: 'extra', booker_cents: 6 }],
    });
    expect(sevenMoneyLine(seven, {}, true)).toBe(
      '10 players share €60.00: each gets €1.14 back. You pay €0.06 more after the match.',
    );
    const playersOnly = sevenInfo({
      extras_needed: 0,
      money_by_benched: [{ benched: 0, players: 10, money: 'refund', each_cents: 114, booker_money: 'none', booker_cents: 0 }],
    });
    expect(sevenMoneyLine(playersOnly, {}, true)).toBe(
      '10 players share €60.00: each gets €1.14 back. Nothing changes for you.',
    );
  });

  it("no money changes for the players, but the captain's amount does", () => {
    const team = halfInfo({
      money_by_benched: [
        { benched: 1, players: 6, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 5 },
      ],
      other_money: { players: 5, money: 'none', each_cents: 0, booker_money: 'extra', booker_cents: 3, pay_all: false },
    });
    expect(halfTeamLine(team, { a5: 'bench', a6: 'remove' })).toBe(
      'Your team: 6 share €30.00, no money changes. You get €0.05 back.',
    );
    expect(halfOtherLine(team)).toBe(
      'Other team: 5 share €30.00, no money changes. Their captain pays €0.03 more after the match.',
    );
    const seven = sevenInfo({
      extras_needed: 0,
      money_by_benched: [{ benched: 0, players: 10, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 4 }],
    });
    expect(sevenMoneyLine(seven, {}, true)).toBe('10 players share €60.00: no money changes. You get €0.04 back.');
    // Not in the game: the booker's own amount isn't said.
    expect(sevenMoneyLine(seven, {}, false)).toBe('10 players share €60.00: no money changes.');
  });

  it('the half-pitch refusals in words', () => {
    expect(switchErrorMessage('not_captain')).toBe("Only a team's captain can switch this booking.");
    expect(switchErrorMessage('opponent_not_joined')).toBe(
      "The other team hasn't joined yet, so you can't switch.",
    );
    expect(switchErrorMessage('other_captain_switches')).toBe(
      'Other team has over 5 players, so their captain switches.',
    );
    expect(switchErrorMessage('both_teams_over_five')).toBe(
      "Both teams have over 5 players, so nobody can switch.",
    );
  });

  it('in Greek too', async () => {
    await i18n.changeLanguage('el');
    try {
      expect(halfTeamLine(halfInfo(), { a5: 'remove', a6: 'remove' })).toBe(
        'Η ομάδα σου: 5 άτομα μοιράζονται 30,00 €· κάθε άτομο πληρώνει 1,00 € επιπλέον μετά τον αγώνα.',
      );
      expect(halfOtherLine(halfInfo())).toBe(
        'Η άλλη ομάδα: 5 άτομα μοιράζονται 30,00 €· κάθε άτομο πληρώνει 1,00 € επιπλέον μετά τον αγώνα.',
      );
      expect(switchErrorMessage('both_teams_over_five')).toBe(
        'Και οι δύο ομάδες έχουν πάνω από 5 άτομα, οπότε δεν γίνεται αλλαγή.',
      );
      expect(switchErrorMessage('other_captain_switches')).toBe(
        'Η άλλη ομάδα έχει πάνω από 5 άτομα, οπότε την αλλαγή την κάνει ο/η αρχηγός της.',
      );
      expect(halfTeamLine(halfInfo(), { a5: 'bench', a6: 'bench' })).toBe(
        'Η ομάδα σου: 7 άτομα μοιράζονται 30,00 €· επιστρέφονται 0,72 € στο καθένα. Παίρνεις πίσω 0,68 €.',
      );
      expect(halfOtherLine(halfInfo({
        other_money: { players: 5, money: 'refund', each_cents: 45, booker_money: 'none', booker_cents: 0, pay_all: false },
      }))).toBe(
        'Η άλλη ομάδα: 5 άτομα μοιράζονται 30,00 €· επιστρέφονται 0,45 € στο καθένα. Για τον/την αρχηγό της δεν αλλάζει κανένα ποσό.',
      );
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
