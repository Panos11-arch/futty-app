import { fireEvent, render, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import { SwitchFormat, type SwitchFormatProps } from '@/components/booking/switch-format';
import { loadWithFile } from '@/components/ui/test-utils';
import { switchInfo } from '@/lib/booking-detail.fixtures';
import { switchErrorMessage, type SevenSwitchInfo, type SevenSwitchRow } from '@/lib/booking-switch';
import { i18n } from '@/lib/i18n';

// The confirm sheet is a Modal: load it with the file, not in the first test.
loadWithFile(Modal, SwitchFormat);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function props(overrides: Partial<SwitchFormatProps> = {}): SwitchFormatProps {
  return {
    info: switchInfo({ to_players_per_side: 6, money: 'credit', each_cents: 100, booker_cents: 100 }),
    isBooker: true,
    live: true,
    inGame: true,
    playersPerSide: 5,
    venueName: 'Nuevo Campo',
    onSwitch: jest.fn(async () => null),
    ...overrides,
  };
}

const button = (name: string) => screen.queryByRole('button', { name });

describe('SwitchFormat: who sees it', () => {
  it('the booker who can switch', async () => {
    await render(<SwitchFormat {...props()} />);
    expect(button('Switch to 6 v 6')).toBeTruthy();
    expect(screen.getByText('You can switch once, until Mon 16 Nov at 12:00.')).toBeTruthy();
  });

  it.each([
    ['a player who is not the booker', { isBooker: false }],
    ["the server says it can't switch", { info: switchInfo({ can_switch: false, refusal: 'switch_closed' }) }],
    ['already switched', { info: switchInfo({ switched: true, can_switch: false, to_players_per_side: null }) }],
    ['a booking that can never switch', { info: null }],
    ['the game has started or was cancelled', { live: false }],
  ])('hidden for %s', async (_, overrides) => {
    await render(<SwitchFormat {...props(overrides as Partial<SwitchFormatProps>)} />);
    expect(button('Switch to 6 v 6')).toBeNull();
    expect(button('Switch to 5 v 5')).toBeNull();
    expect(screen.queryByText(/You can switch once/)).toBeNull();
  });
});

describe('SwitchFormat: two taps', () => {
  it('the first tap shows the money, from the server; only the second switches', async () => {
    const p = props();
    await render(<SwitchFormat {...p} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Switch to 6 v 6' }));
    expect(
      screen.getByText("Each player who has paid gets €1.00 back as credit at Nuevo Campo. A payment that's still held gets it when it's taken."),
    ).toBeTruthy();
    expect(screen.getByText('Every player is told.')).toBeTruthy();
    expect(p.onSwitch).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm switch' }));
    expect(p.onSwitch).toHaveBeenCalledTimes(1);
    expect(p.onSwitch).toHaveBeenCalledWith(6);
  });

  it('6 v 6 -> 5 v 5: what each player pays more, and "Keep as is" switches nothing', async () => {
    const p = props({ info: switchInfo(), playersPerSide: 6 });
    await render(<SwitchFormat {...p} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Switch to 5 v 5' }));
    expect(
      screen.getByText(
        'Each player who has paid, in the app or in cash at the venue, pays €1.00 more after the match, charged to their card with the top-ups.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep as is' }));
    expect(p.onSwitch).not.toHaveBeenCalled();
  });

  it('pay-all: no money changes', async () => {
    await render(<SwitchFormat {...props({ info: switchInfo({ to_players_per_side: 6, money: 'none' }) })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Switch to 6 v 6' }));
    expect(screen.getByText('You paid for everyone, so no money changes.')).toBeTruthy();
  });
});

describe("SwitchFormat: the server's refusals", () => {
  it.each([
    ["Kickoff is too close, so this booking can't be switched now.", 'switch_closed'],
    ['This booking has already been switched. A booking can only be switched once.', 'already_switched'],
    ["More than 10 players have joined, so it can't go back to 5 v 5.", 'too_many_players'],
    ['Only the booker can switch this booking.', 'not_booker'],
    ["This venue doesn't allow 6 v 6 on this pitch.", 'six_a_side_not_allowed'],
    ["This booking can't be switched.", 'not_switchable'],
    ['The booking is already that format.', 'already_that_format'],
    ['This booking has been cancelled.', 'booking_cancelled'],
    ['Finish paying for the booking first, then you can switch it.', 'booking_not_confirmed'],
  ])('shows "%s" (%s) in the sheet', async (message, code) => {
    // The screen's onSwitch resolves to lib/booking-switch's words for the code.
    const p = props({ onSwitch: jest.fn(async () => switchErrorMessage(code)) });
    await render(<SwitchFormat {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Switch to 6 v 6' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm switch' }));
    expect(await screen.findByText(message)).toBeTruthy();
    // The sheet stays open, with the money still shown.
    expect(screen.getByText('Every player is told.')).toBeTruthy();
  });
});

// P2 (Panos, 8 December): a 7 v 7 on Pitch 1 + 2 switching to 5 v 5, with
// spec 13's worked example amounts as booking_switch_info sends them.
const SEVEN_ROWS: SevenSwitchRow[] = [
  { benched: 0, players: 10, money: 'refund', each_cents: 114, booker_money: 'refund', booker_cents: 118 },
  { benched: 1, players: 11, money: 'refund', each_cents: 169, booker_money: 'refund', booker_cents: 168 },
  { benched: 2, players: 12, money: 'refund', each_cents: 214, booker_money: 'refund', booker_cents: 218 },
  { benched: 3, players: 13, money: 'refund', each_cents: 253, booker_money: 'refund', booker_cents: 250 },
  { benched: 4, players: 14, money: 'refund', each_cents: 286, booker_money: 'refund', booker_cents: 282 },
];

function sevenInfo(overrides: Partial<SevenSwitchInfo> = {}): SevenSwitchInfo {
  return {
    ...switchInfo({ money: 'refund', each_cents: 114, booker_cents: 118 }),
    from_players_per_side: 7,
    to_players_per_side: 5,
    pay_all: false,
    extras_needed: 4,
    extra_players: [10, 11, 12, 13].map((n) => ({
      share_id: `s${n}`,
      name: `Player ${n}`,
      refund_cents: n === 13 ? 714 : 759,
      held_cents: 0,
      cash_back_cents: 0,
    })),
    money_by_benched: SEVEN_ROWS,
    new_price_cents: 6000,
    kept_pitch: 'Pitch 1',
    freed_pitch: 'Pitch 2',
    ...overrides,
  };
}

const confirmButton = () => screen.getByTestId('switch-seven-confirm');
const isDisabled = () => !!confirmButton().props.accessibilityState?.disabled;

async function openSeven(overrides: Partial<SwitchFormatProps> = {}) {
  const p = props({ info: sevenInfo(), playersPerSide: 7, ...overrides });
  await render(<SwitchFormat {...p} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Switch to 5 v 5' }));
  return p;
}

describe('SwitchFormat: 7 v 7 -> 5 v 5', () => {
  it('the header, the notice, the choice, the players and the pitch freed', async () => {
    await openSeven();
    expect(screen.getByText('Now 5 v 5')).toBeTruthy();
    expect(screen.getByText('On Pitch 1, instead of two pitches.')).toBeTruthy();
    expect(
      screen.getByText(
        'You can switch once. Benched players stay and pay an equal share. Removed players leave the game and get their money back. Mark 4 players Bench or Remove.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('switch-seven-keep')).toBeTruthy();
    expect(screen.getByTestId('switch-seven-five')).toBeTruthy();
    expect(screen.getByText('7 v 7')).toBeTruthy();
    expect(screen.getByText('5 v 5')).toBeTruthy();
    for (const n of [10, 11, 12, 13]) expect(screen.getByText(`Player ${n}`)).toBeTruthy();
    expect(screen.getAllByText('Plays.')).toHaveLength(4);
    expect(screen.getByText('0 of 4 marked')).toBeTruthy();
    expect(screen.getByText('Mark the players to see the money.')).toBeTruthy();
    expect(screen.getByText('Pitch 2 will be free for others.')).toBeTruthy();
    expect(isDisabled()).toBe(true);
  });

  it('4 removed: €1.14 back each (you €1.18); Switch sends the marks', async () => {
    const p = await openSeven();
    for (const n of [10, 11, 12, 13]) await fireEvent.press(screen.getByTestId(`switch-remove-s${n}`));
    expect(screen.getByText('4 of 4 marked')).toBeTruthy();
    expect(screen.getAllByText('Removed: gets €7.59 back.')).toHaveLength(3);
    // Player 13 is Premium: no fee on his own spot.
    expect(screen.getByText('Removed: gets €7.14 back.')).toBeTruthy();
    expect(screen.getByText('10 players share €60.00: each gets €1.14 back. You get €1.18 back.')).toBeTruthy();
    expect(isDisabled()).toBe(false);
    await fireEvent.press(confirmButton());
    expect(p.onSwitch).toHaveBeenCalledWith(5, { s10: 'remove', s11: 'remove', s12: 'remove', s13: 'remove' });
  });

  it('2 benched + 2 removed: €2.14 back each (you €2.18); tapping a mark again takes it off', async () => {
    await openSeven();
    await fireEvent.press(screen.getByTestId('switch-bench-s10'));
    await fireEvent.press(screen.getByTestId('switch-bench-s11'));
    await fireEvent.press(screen.getByTestId('switch-remove-s12'));
    expect(isDisabled()).toBe(true);
    await fireEvent.press(screen.getByTestId('switch-remove-s13'));
    expect(screen.getAllByText('Bench: stays and pays an equal share.')).toHaveLength(2);
    expect(screen.getByText('12 players share €60.00: each gets €2.14 back. You get €2.18 back.')).toBeTruthy();
    // Tapping a mark again takes it off.
    await fireEvent.press(screen.getByTestId('switch-bench-s11'));
    expect(screen.getByText('3 of 4 marked')).toBeTruthy();
    expect(isDisabled()).toBe(true);
  });

  it('1 benched + 3 removed: 11 players, €1.69 back each (you €1.68)', async () => {
    await openSeven();
    await fireEvent.press(screen.getByTestId('switch-bench-s10'));
    for (const n of [11, 12, 13]) await fireEvent.press(screen.getByTestId(`switch-remove-s${n}`));
    expect(screen.getByText('11 players share €60.00: each gets €1.69 back. You get €1.68 back.')).toBeTruthy();
  });

  it('7 v 7 keeps it as is: no players, no Switch', async () => {
    await openSeven();
    for (const n of [10, 11, 12, 13]) await fireEvent.press(screen.getByTestId(`switch-remove-s${n}`));
    await fireEvent.press(screen.getByTestId('switch-seven-keep'));
    expect(screen.queryByText('Player 10')).toBeNull();
    expect(screen.queryByText('Pitch 2 will be free for others.')).toBeNull();
    expect(isDisabled()).toBe(true);
  });

  it('10 players or fewer: nothing to mark, the switch sends no marks', async () => {
    const p = await openSeven({ info: sevenInfo({ extras_needed: 0, extra_players: [], money_by_benched: [SEVEN_ROWS[0]] }) });
    expect(screen.queryByText('0 of 0 marked')).toBeNull();
    expect(screen.getByText('10 players share €60.00: each gets €1.14 back. You get €1.18 back.')).toBeTruthy();
    await fireEvent.press(confirmButton());
    expect(p.onSwitch).toHaveBeenCalledWith(5);
  });

  it('pay-all: €40.00 back to the booker', async () => {
    await openSeven({
      info: sevenInfo({
        pay_all: true,
        extra_players: [10, 11, 12, 13].map((n) => ({ share_id: `s${n}`, name: `Player ${n}`, refund_cents: 0, held_cents: 0, cash_back_cents: 0 })),
        money_by_benched: [{ benched: 0, players: 10, money: 'none', each_cents: 0, booker_money: 'refund', booker_cents: 4000 }],
      }),
    });
    for (const n of [10, 11, 12, 13]) await fireEvent.press(screen.getByTestId(`switch-remove-s${n}`));
    expect(screen.getAllByText('Removed: you paid for everyone, so the spot goes.')).toHaveLength(4);
    expect(screen.getByText('Now €60.00: €40.00 back to your card.')).toBeTruthy();
  });

  it("the server's refusal stays in the sheet", async () => {
    await openSeven({ onSwitch: jest.fn(async () => switchErrorMessage('invalid_choices')) });
    for (const n of [10, 11, 12, 13]) await fireEvent.press(screen.getByTestId(`switch-remove-s${n}`));
    await fireEvent.press(confirmButton());
    expect(await screen.findByText('The players have changed. Close this and try again.')).toBeTruthy();
    expect(screen.getByText('Now 5 v 5')).toBeTruthy();
  });
});

// P2b (Panos, 8 December): a half-pitch 7 v 7 on Pitch 1 + 2 (€35.00 a team)
// switching to 5 v 5 (€30.00 a team), with spec 13's P2b amounts as
// booking_switch_info sends them to each captain: team A 7 at €5.00, team B
// 5 at €5.00.
const HALF_ROWS: SevenSwitchRow[] = [
  { benched: 0, players: 5, money: 'extra', each_cents: 100, booker_money: 'extra', booker_cents: 100 },
  { benched: 1, players: 6, money: 'none', each_cents: 0, booker_money: 'none', booker_cents: 0 },
  { benched: 2, players: 7, money: 'refund', each_cents: 72, booker_money: 'refund', booker_cents: 68 },
];

function halfInfo(overrides: Partial<SevenSwitchInfo> = {}): SevenSwitchInfo {
  return sevenInfo({
    money: 'extra',
    each_cents: 100,
    booker_cents: 100,
    half: true,
    team: 'a',
    extras_needed: 2,
    extra_players: [5, 6].map((n) => ({
      share_id: `a${n}`,
      name: `A player ${n}`,
      refund_cents: n === 6 ? 500 : 545,
      held_cents: 0,
      cash_back_cents: 0,
    })),
    money_by_benched: HALF_ROWS,
    other_money: { players: 5, money: 'extra', each_cents: 100, booker_money: 'extra', booker_cents: 100, pay_all: false },
    team_price_cents: 3000,
    ...overrides,
  });
}

/** Team B's captain when both teams have 5: nothing to mark. */
const halfBothFive = (overrides: Partial<SevenSwitchInfo> = {}) =>
  halfInfo({ team: 'b', extras_needed: 0, extra_players: [], money_by_benched: [HALF_ROWS[0]], ...overrides });

describe('SwitchFormat: a half-pitch 7 v 7 -> 5 v 5', () => {
  it('the captain who switches marks his own players above 5; both teams get a money line', async () => {
    // Side A's captain is the booker; isBooker doesn't matter on a half pitch.
    const p = await openSeven({ info: halfInfo(), isBooker: false });
    expect(screen.getByText('Now 5 v 5')).toBeTruthy();
    expect(screen.getByText(/Mark 2 players Bench or Remove\.$/)).toBeTruthy();
    expect(screen.getByText('A player 5')).toBeTruthy();
    expect(screen.getByText('A player 6')).toBeTruthy();
    expect(screen.getByText('0 of 2 marked')).toBeTruthy();
    expect(screen.getByText('Mark the players to see the money.')).toBeTruthy();
    expect(screen.getByText('Other team: 5 share €30.00; each tops up €1.00 later.')).toBeTruthy();
    expect(screen.getByText("Both teams' players are told.")).toBeTruthy();
    expect(screen.getByText('Pitch 2 will be free for others.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('switch-remove-a5'));
    await fireEvent.press(screen.getByTestId('switch-remove-a6'));
    expect(screen.getByText('Removed: gets €5.45 back.')).toBeTruthy();
    // A Premium player paid no fee.
    expect(screen.getByText('Removed: gets €5.00 back.')).toBeTruthy();
    expect(screen.getByText('Your team: 5 share €30.00; each tops up €1.00 later.')).toBeTruthy();
    await fireEvent.press(confirmButton());
    expect(p.onSwitch).toHaveBeenCalledWith(5, { a5: 'remove', a6: 'remove' });
  });

  it('2 benched: €0.72 back each, you €0.68', async () => {
    await openSeven({ info: halfInfo() });
    await fireEvent.press(screen.getByTestId('switch-bench-a5'));
    await fireEvent.press(screen.getByTestId('switch-bench-a6'));
    expect(screen.getByText('Your team: 7 share €30.00, €0.72 back each. You get €0.68 back.')).toBeTruthy();
  });

  it('both teams have 5: the other captain switches too, with nothing to mark', async () => {
    const p = await openSeven({ info: halfBothFive(), isBooker: false });
    expect(screen.queryByText(/marked$/)).toBeNull();
    expect(screen.queryByTestId('switch-bench-a5')).toBeNull();
    expect(screen.getByText('Your team: 5 share €30.00; each tops up €1.00 later.')).toBeTruthy();
    expect(screen.getByText('Other team: 5 share €30.00; each tops up €1.00 later.')).toBeTruthy();
    expect(isDisabled()).toBe(false);
    await fireEvent.press(confirmButton());
    expect(p.onSwitch).toHaveBeenCalledWith(5);
  });

  it("the captain whose team has 5 or fewer, while the other has more: the server's message, no Switch", async () => {
    await render(
      <SwitchFormat
        {...props({
          info: halfBothFive({ can_switch: false, refusal: 'other_captain_switches' }),
          isBooker: false,
          playersPerSide: 7,
        })}
      />,
    );
    expect(
      screen.getByText('Other team has over 5 players, so their captain switches.'),
    ).toBeTruthy();
    expect(button('Switch to 5 v 5')).toBeNull();
    expect(screen.queryByText(/You can switch once/)).toBeNull();
  });

  it('both teams have more than 5: why nobody can switch', async () => {
    await render(
      <SwitchFormat {...props({ info: halfInfo({ can_switch: false, refusal: 'both_teams_over_five' }), playersPerSide: 7 })} />,
    );
    expect(screen.getByText("Both teams have over 5 players, so nobody can switch.")).toBeTruthy();
    expect(button('Switch to 5 v 5')).toBeNull();
  });

  it.each([
    ['a player who is not a captain (the server sends nothing)', { info: null, isBooker: false }],
    ['the booking has started or was cancelled', { info: halfBothFive({ can_switch: false, refusal: 'other_captain_switches' }), live: false }],
    ['already switched', { info: halfInfo({ switched: true, can_switch: false, refusal: 'already_switched' }) }],
  ])('nothing for %s', async (_, overrides) => {
    await render(<SwitchFormat {...props({ playersPerSide: 7, ...(overrides as Partial<SwitchFormatProps>) })} />);
    expect(button('Switch to 5 v 5')).toBeNull();
    expect(screen.queryByText(/The other team has over 5/)).toBeNull();
    expect(screen.queryByText(/You can switch once/)).toBeNull();
  });

  it('in Greek: "Αλλαγή σε 5x5" and both teams\' money lines', async () => {
    await i18n.changeLanguage('el');
    try {
      const p = props({ info: halfInfo(), playersPerSide: 7 });
      await render(<SwitchFormat {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Αλλαγή σε 5x5' }));
      expect(screen.getByText('Τώρα 5x5')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('switch-remove-a5'));
      await fireEvent.press(screen.getByTestId('switch-remove-a6'));
      expect(
        screen.getByText('Η ομάδα σου: 5 άτομα μοιράζονται 30,00 €· κάθε άτομο πληρώνει 1,00 € επιπλέον μετά τον αγώνα.'),
      ).toBeTruthy();
      expect(
        screen.getByText('Η άλλη ομάδα: 5 άτομα μοιράζονται 30,00 €· κάθε άτομο πληρώνει 1,00 € επιπλέον μετά τον αγώνα.'),
      ).toBeTruthy();
      expect(screen.getByText('Ενημερώνονται τα άτομα και των δύο ομάδων.')).toBeTruthy();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});
